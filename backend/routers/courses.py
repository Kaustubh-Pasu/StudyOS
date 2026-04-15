import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.db.connection import get_session
from backend.middleware.auth import get_current_user
from backend.models.orm import Course, Topic, User
from backend.models.schemas import CourseCreate, CourseOut

router = APIRouter(tags=["courses"])


@router.get("/courses", response_model=list[CourseOut])
async def list_courses(
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> list[CourseOut]:
    result = await session.execute(
        select(Course, func.count(Topic.id).label("topic_count"))
        .outerjoin(Topic, Topic.course_id == Course.id)
        .where(Course.user_id == current_user.id)
        .group_by(Course.id)
        .order_by(Course.created_at.desc())
    )
    rows = result.all()
    return [
        CourseOut(
            id=course.id,
            name=course.name,
            semester=course.semester,
            color=course.color,
            topic_count=count,
            created_at=course.created_at,
        )
        for course, count in rows
    ]


@router.get("/courses/{course_id}", response_model=CourseOut)
async def get_course(
    course_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> CourseOut:
    result = await session.execute(
        select(Course, func.count(Topic.id).label("topic_count"))
        .outerjoin(Topic, Topic.course_id == Course.id)
        .where(Course.id == course_id, Course.user_id == current_user.id)
        .group_by(Course.id)
    )
    row = result.one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Course not found")
    course, count = row
    return CourseOut(
        id=course.id,
        name=course.name,
        semester=course.semester,
        color=course.color,
        topic_count=count,
        created_at=course.created_at,
    )


@router.post("/courses", response_model=CourseOut, status_code=status.HTTP_201_CREATED)
async def create_course(
    body: CourseCreate,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> CourseOut:
    course = Course(
        user_id=current_user.id,
        name=body.name,
        semester=body.semester,
        color=body.color,
    )
    session.add(course)
    await session.commit()
    await session.refresh(course)
    return CourseOut(
        id=course.id,
        name=course.name,
        semester=course.semester,
        color=course.color,
        topic_count=0,
        created_at=course.created_at,
    )


@router.delete("/courses/{course_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_course(
    course_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> None:
    result = await session.execute(
        select(Course).where(Course.id == course_id, Course.user_id == current_user.id)
    )
    course = result.scalar_one_or_none()
    if course is None:
        raise HTTPException(status_code=404, detail="Course not found")
    await session.delete(course)
    await session.commit()
