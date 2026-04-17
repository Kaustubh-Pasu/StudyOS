import json
import uuid
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from backend.db.connection import get_session
from backend.middleware.auth import get_current_user
from backend.models.orm import ChatMessage, Deadline, StudyDay, User
from backend.models.schemas import ChatMessageOut, ChatRequest, ChatResponse, ScheduleAction
from backend.services import claude, plan_generator

router = APIRouter(tags=["chat"])


def _build_schedule_context(study_days: list[StudyDay], deadlines: list[Deadline]) -> str:
    """Serialize upcoming schedule into a compact text block for Claude."""
    lines: list[str] = []

    lines.append("Study sessions:")
    if study_days:
        for sd in study_days:
            status = "done" if sd.completed else ("skipped" if sd.skipped else "scheduled")
            lines.append(
                f"  {sd.date} — {sd.topic.name} ({sd.course.name}) [id: {sd.id}] [{status}]"
            )
    else:
        lines.append("  (none scheduled)")

    lines.append("\nUpcoming deadlines:")
    if deadlines:
        for d in deadlines:
            lines.append(f"  {d.due_date} — {d.title} ({d.type}) for {d.course.name}")
    else:
        lines.append("  (none)")

    return "\n".join(lines)


async def _apply_action(
    action: ScheduleAction,
    user: User,
    session: AsyncSession,
) -> None:
    """Apply a single schedule action directly via the DB session."""
    result = await session.execute(
        select(StudyDay)
        .where(StudyDay.id == action.study_day_id, StudyDay.user_id == user.id)
        .options(selectinload(StudyDay.topic), selectinload(StudyDay.course))
    )
    study_day = result.scalar_one_or_none()
    if study_day is None:
        return  # stale ID — ignore silently

    if action.type == "reschedule" and action.new_date:
        study_day.date = action.new_date
        await session.commit()

    elif action.type == "skip":
        was_skipped = study_day.skipped
        study_day.skipped = True
        await session.commit()
        if not was_skipped:
            await session.refresh(study_day)
            await plan_generator.redistribute_skipped(session, study_day)

    elif action.type == "mark_complete":
        study_day.completed = True
        await session.commit()


@router.post("/chat", response_model=ChatResponse)
async def send_message(
    body: ChatRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> ChatResponse:
    # Load conversation history
    history_result = await session.execute(
        select(ChatMessage)
        .where(ChatMessage.conversation_id == body.conversation_id)
        .order_by(ChatMessage.created_at)
        .limit(100)
    )
    history_rows = history_result.scalars().all()
    history = [{"role": m.role, "content": m.content} for m in history_rows]

    # Build schedule context: next 14 days of study sessions + all upcoming deadlines
    today = date.today()
    end = today + timedelta(days=14)

    sd_result = await session.execute(
        select(StudyDay)
        .where(
            StudyDay.user_id == current_user.id,
            StudyDay.date.between(today, end),
        )
        .options(selectinload(StudyDay.topic), selectinload(StudyDay.course))
        .order_by(StudyDay.date)
    )
    study_days = sd_result.scalars().all()

    dl_result = await session.execute(
        select(Deadline)
        .join(Deadline.course)
        .where(Deadline.due_date >= today)
        .options(selectinload(Deadline.course))
        .order_by(Deadline.due_date)
        .limit(20)
    )
    deadlines = dl_result.scalars().all()

    schedule_context = _build_schedule_context(list(study_days), list(deadlines))

    # Call Claude
    response_text, raw_actions = await claude.chat_with_schedule(
        history=history,
        schedule_context=schedule_context,
        today=str(today),
        user_message=body.message,
    )

    # Persist user message
    user_msg = ChatMessage(
        conversation_id=body.conversation_id,
        role="user",
        content=body.message,
    )
    session.add(user_msg)
    await session.commit()

    # Apply any schedule actions
    actions: list[ScheduleAction] = []
    for raw in raw_actions:
        try:
            action = ScheduleAction(**raw)
            await _apply_action(action, current_user, session)
            actions.append(action)
        except Exception:
            pass  # skip malformed actions

    # Persist assistant message
    assistant_msg = ChatMessage(
        conversation_id=body.conversation_id,
        role="assistant",
        content=response_text,
    )
    session.add(assistant_msg)
    await session.commit()

    return ChatResponse(
        response=response_text,
        actions=actions,
        conversation_id=body.conversation_id,
    )


@router.get("/chat/history", response_model=list[ChatMessageOut])
async def get_history(
    conversation_id: str = "default",
    _: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> list[ChatMessageOut]:
    result = await session.execute(
        select(ChatMessage)
        .where(ChatMessage.conversation_id == conversation_id)
        .order_by(ChatMessage.created_at)
        .limit(50)
    )
    rows = result.scalars().all()
    return [ChatMessageOut.model_validate(m) for m in rows]


@router.delete("/chat/history", status_code=204)
async def clear_history(
    conversation_id: str = "default",
    _: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> None:
    await session.execute(
        delete(ChatMessage).where(ChatMessage.conversation_id == conversation_id)
    )
    await session.commit()
