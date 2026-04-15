import uuid
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from backend.db.connection import get_session
from backend.middleware.auth import get_current_user
from backend.models.orm import StudyDay, User
from backend.models.schemas import StudyDayOut, StudyDayUpdate
from backend.services import plan_generator

router = APIRouter(tags=["plan"])


def _study_day_query(user_id: uuid.UUID):
    """Base query for study days with eager-loaded relationships."""
    return (
        select(StudyDay)
        .where(StudyDay.user_id == user_id, StudyDay.skipped.is_(False))
        .options(selectinload(StudyDay.topic), selectinload(StudyDay.course))
    )


@router.get("/plan/today", response_model=list[StudyDayOut])
async def get_today_plan(
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> list[StudyDayOut]:
    today = date.today()
    result = await session.execute(
        _study_day_query(current_user.id)
        .where(StudyDay.date == today)
        .order_by(StudyDay.course_id)
    )
    study_days = result.scalars().all()
    return [StudyDayOut.model_validate(sd) for sd in study_days]


@router.get("/plan/week", response_model=list[StudyDayOut])
async def get_week_plan(
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> list[StudyDayOut]:
    today = date.today()
    end = today + timedelta(days=6)
    result = await session.execute(
        _study_day_query(current_user.id)
        .where(StudyDay.date.between(today, end))
        .order_by(StudyDay.date, StudyDay.course_id)
    )
    study_days = result.scalars().all()
    return [StudyDayOut.model_validate(sd) for sd in study_days]


@router.patch("/plan/{study_day_id}", response_model=StudyDayOut)
async def update_study_day(
    study_day_id: uuid.UUID,
    body: StudyDayUpdate,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> StudyDayOut:
    result = await session.execute(
        select(StudyDay)
        .where(StudyDay.id == study_day_id, StudyDay.user_id == current_user.id)
        .options(selectinload(StudyDay.topic), selectinload(StudyDay.course))
    )
    study_day = result.scalar_one_or_none()
    if study_day is None:
        raise HTTPException(status_code=404, detail="Study day not found")

    was_skipped = study_day.skipped

    if body.completed is not None:
        study_day.completed = body.completed
    if body.skipped is not None:
        study_day.skipped = body.skipped
    if body.date is not None:
        study_day.date = body.date

    # If skipping for the first time, redistribute to a future date
    if body.skipped is True and not was_skipped:
        await session.commit()
        await session.refresh(study_day)
        await plan_generator.redistribute_skipped(session, study_day)
        # redistribute_skipped commits internally, which expires all attrs on study_day.
        # Re-fetch with selectinload so .topic and .course are populated for serialization.
        refetch = await session.execute(
            select(StudyDay)
            .where(StudyDay.id == study_day_id)
            .options(selectinload(StudyDay.topic), selectinload(StudyDay.course))
        )
        study_day = refetch.scalar_one()
    else:
        await session.commit()
        await session.refresh(study_day)

    return StudyDayOut.model_validate(study_day)
