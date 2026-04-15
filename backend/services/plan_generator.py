import uuid
from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.models.orm import Deadline, StudyDay, Topic
from backend.services import claude


async def generate_and_save_plan(
    session: AsyncSession,
    course_id: uuid.UUID,
    user_id: uuid.UUID,
) -> int:
    """Generate a day-by-day study plan via Claude and save it to study_days.

    Must be called AFTER topics and deadlines have been committed to the DB,
    because it fetches them by course_id. Returns the number of rows inserted.
    """
    topics_result = await session.execute(
        select(Topic).where(Topic.course_id == course_id)
    )
    topics = topics_result.scalars().all()

    deadlines_result = await session.execute(
        select(Deadline).where(Deadline.course_id == course_id)
    )
    deadlines = deadlines_result.scalars().all()

    today = date.today()

    if deadlines:
        earliest = min(d.due_date for d in deadlines)
        # Clamp start_date to today so Claude never generates mostly-past plans.
        start_date = max(earliest - timedelta(days=60), today).isoformat()
    else:
        start_date = today.isoformat()

    topics_json = [
        {"id": str(t.id), "name": t.name, "week_number": t.week_number, "priority": t.priority}
        for t in topics
    ]
    deadlines_json = [
        {"title": d.title, "due_date": d.due_date.isoformat(), "type": d.type}
        for d in deadlines
    ]

    plan = await claude.generate_study_plan(
        topics=topics_json,
        deadlines=deadlines_json,
        start_date=start_date,
        today=today.isoformat(),
    )

    # Build a topic_id lookup to validate references from Claude
    valid_topic_ids = {str(t.id) for t in topics}

    rows_inserted = 0
    for item in plan:
        topic_id_str = item.get("topic_id")
        day_str = item.get("date")
        if not topic_id_str or not day_str:
            continue
        if topic_id_str not in valid_topic_ids:
            continue  # Claude hallucinated a topic_id — skip it
        try:
            day = date.fromisoformat(day_str)
        except ValueError:
            continue
        if day < today:
            continue  # Never schedule in the past

        study_day = StudyDay(
            user_id=user_id,
            course_id=course_id,
            topic_id=uuid.UUID(topic_id_str),
            date=day,
        )
        session.add(study_day)
        rows_inserted += 1

    await session.commit()
    return rows_inserted


async def redistribute_skipped(session: AsyncSession, study_day: StudyDay) -> None:
    """Create a new study session for a skipped topic on the next available date.

    "Next available" = non-Sunday date after study_day.date with fewer than 2
    topics already scheduled for that user. If no slot is found in 60 days, no
    row is inserted (the topic simply falls off the schedule).
    """
    today = date.today()
    search_start = max(study_day.date + timedelta(days=1), today)

    candidate = search_start
    slot_count = 0
    found = False
    for _ in range(60):  # Search up to 60 days ahead
        if candidate.weekday() == 6:  # Sunday
            candidate += timedelta(days=1)
            continue

        count_result = await session.execute(
            select(func.count(StudyDay.id)).where(
                StudyDay.user_id == study_day.user_id,
                StudyDay.date == candidate,
                StudyDay.skipped.is_(False),
            )
        )
        slot_count = count_result.scalar_one()
        if slot_count < 2:
            found = True
            break
        candidate += timedelta(days=1)

    if not found:
        # No available slot in the next 60 days — skip silently.
        return

    new_day = StudyDay(
        user_id=study_day.user_id,
        course_id=study_day.course_id,
        topic_id=study_day.topic_id,
        date=candidate,
    )
    session.add(new_day)
    await session.commit()
