import uuid

from fastapi import Depends
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from backend.config import LOCAL_USER_ID
from backend.db.connection import get_session
from backend.models.orm import User


async def get_current_user(
    session: AsyncSession = Depends(get_session),
) -> User:
    """Return the single local user, creating them on first run."""
    user_id = uuid.UUID(LOCAL_USER_ID)

    stmt = (
        pg_insert(User)
        .values(id=user_id, email="local@studyos.local")
        .on_conflict_do_nothing(index_elements=["id"])
    )
    await session.execute(stmt)
    await session.commit()

    result = await session.execute(select(User).where(User.id == user_id))
    return result.scalar_one()
