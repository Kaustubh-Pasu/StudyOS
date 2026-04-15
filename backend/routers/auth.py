from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from backend.db.connection import get_session
from backend.middleware.auth import get_current_user
from backend.models.orm import User
from backend.models.schemas import UserOut

router = APIRouter(tags=["auth"])


@router.post("/auth/session", response_model=UserOut)
async def create_session(current_user: User = Depends(get_current_user)) -> UserOut:
    """Validate Supabase JWT and upsert user. Called by frontend on every login."""
    return UserOut.model_validate(current_user)
