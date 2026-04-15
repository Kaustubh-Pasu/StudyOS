import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.db.connection import get_session
from backend.middleware.auth import get_current_user
from backend.models.orm import Course, Deadline, Topic, User
from backend.models.schemas import DeadlineOut, TopicOut

router = APIRouter(tags=["topics"])


@router.get("/courses/{course_id}/topics", response_model=list[TopicOut])
async def list_topics(
    course_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> list[TopicOut]:
    course_result = await session.execute(
        select(Course).where(Course.id == course_id, Course.user_id == current_user.id)
    )
    if course_result.scalar_one_or_none() is None:
        raise HTTPException(status_code=404, detail="Course not found")

    result = await session.execute(
        select(Topic)
        .where(Topic.course_id == course_id)
        .order_by(Topic.week_number.asc().nulls_last())
    )
    topics = result.scalars().all()
    return [TopicOut.model_validate(t) for t in topics]


@router.get("/courses/{course_id}/deadlines", response_model=list[DeadlineOut])
async def list_deadlines(
    course_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> list[DeadlineOut]:
    course_result = await session.execute(
        select(Course).where(Course.id == course_id, Course.user_id == current_user.id)
    )
    if course_result.scalar_one_or_none() is None:
        raise HTTPException(status_code=404, detail="Course not found")

    result = await session.execute(
        select(Deadline)
        .where(Deadline.course_id == course_id)
        .order_by(Deadline.due_date.asc())
    )
    deadlines = result.scalars().all()
    return [DeadlineOut.model_validate(d) for d in deadlines]
