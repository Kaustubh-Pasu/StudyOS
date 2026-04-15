import uuid

from fastapi import Depends, HTTPException, Request
from jose import JWTError, jwt
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from backend.config import settings
from backend.db.connection import get_session
from backend.models.orm import User

SUPABASE_JWT_ALGORITHM = "HS256"


async def get_current_user(
    request: Request,
    session: AsyncSession = Depends(get_session),
) -> User:
    auth_header = request.headers.get("Authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or invalid Authorization header")

    token = auth_header.removeprefix("Bearer ")

    try:
        payload = jwt.decode(
            token,
            settings.supabase_jwt_secret,
            algorithms=[SUPABASE_JWT_ALGORITHM],
            options={"verify_aud": False},  # Supabase JWTs use "authenticated" audience
        )
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid or expired token")

    sub = payload.get("sub")
    email = payload.get("email")

    if not sub or not email:
        raise HTTPException(status_code=401, detail="Token missing required fields")

    try:
        user_id = uuid.UUID(sub)
    except ValueError:
        raise HTTPException(status_code=401, detail="Token sub is not a valid UUID")

    # Upsert via INSERT ... ON CONFLICT DO NOTHING to avoid race conditions on first login.
    # Two concurrent requests with the same new user both attempt insert; only one succeeds.
    stmt = (
        pg_insert(User)
        .values(id=user_id, email=email)
        .on_conflict_do_nothing(index_elements=["id"])
    )
    await session.execute(stmt)
    await session.commit()

    result = await session.execute(select(User).where(User.id == user_id))
    user = result.scalar_one()

    return user
