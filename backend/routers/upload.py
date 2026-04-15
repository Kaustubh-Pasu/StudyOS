import uuid

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.db.connection import get_session
from backend.middleware.auth import get_current_user
from backend.models.orm import Course, Deadline, Topic, User
from backend.models.schemas import DeadlineOut, TopicOut, UploadResult
from backend.services import claude, pdf_parser, plan_generator

router = APIRouter(tags=["upload"])


@router.post("/courses/{course_id}/upload", response_model=UploadResult)
async def upload_syllabus(
    course_id: uuid.UUID,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> UploadResult:
    # Verify course ownership
    result = await session.execute(
        select(Course).where(Course.id == course_id, Course.user_id == current_user.id)
    )
    course = result.scalar_one_or_none()
    if course is None:
        raise HTTPException(status_code=404, detail="Course not found")

    # Extract text from PDF
    text = await pdf_parser.extract_text(file)
    if len(text.strip()) < 100:
        raise HTTPException(
            status_code=400,
            detail="PDF appears to be scanned and unreadable. Please use a text-based PDF.",
        )

    # Parse with Claude
    try:
        parsed = await claude.parse_syllabus(text)
    except ValueError:
        raise HTTPException(
            status_code=400,
            detail="Failed to parse syllabus. Please try again.",
        )

    # Replace existing topics and deadlines for this course (re-upload scenario)
    await session.execute(delete(Topic).where(Topic.course_id == course_id))
    await session.execute(delete(Deadline).where(Deadline.course_id == course_id))

    # Insert new topics
    new_topics = []
    for t in parsed.get("topics", []):
        topic = Topic(
            course_id=course_id,
            name=t["name"],
            week_number=t.get("week_number"),
        )
        session.add(topic)
        new_topics.append(topic)

    # Insert new deadlines
    new_deadlines = []
    for d in parsed.get("deadlines", []):
        deadline = Deadline(
            course_id=course_id,
            title=d["title"],
            due_date=d["due_date"],
            type=d.get("type", "homework"),
        )
        session.add(deadline)
        new_deadlines.append(deadline)

    # Commit topics and deadlines BEFORE generating the plan.
    # plan_generator fetches them by course_id — they must exist with UUIDs.
    await session.commit()
    for t in new_topics:
        await session.refresh(t)
    for d in new_deadlines:
        await session.refresh(d)

    # Generate and save the study plan
    plan_count = await plan_generator.generate_and_save_plan(
        session=session,
        course_id=course_id,
        user_id=current_user.id,
    )

    return UploadResult(
        topics=[TopicOut.model_validate(t) for t in new_topics],
        deadlines=[DeadlineOut.model_validate(d) for d in new_deadlines],
        plan_generated=plan_count > 0,
    )
