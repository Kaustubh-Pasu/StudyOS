import uuid

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.dialects.postgresql import insert as pg_insert

from backend.config import LOCAL_USER_ID, settings
from backend.db.connection import AsyncSessionLocal
from backend.models.orm import User
from backend.models.schemas import HealthOut
from backend.routers import chat, courses, plan, topics, upload

app = FastAPI(title="StudyOS API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.frontend_url, "http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(courses.router, prefix="/api/v1")
app.include_router(upload.router, prefix="/api/v1")
app.include_router(topics.router, prefix="/api/v1")
app.include_router(plan.router, prefix="/api/v1")
app.include_router(chat.router, prefix="/api/v1")


@app.on_event("startup")
async def ensure_local_user() -> None:
    """Upsert the hardcoded local user so all FK references resolve."""
    async with AsyncSessionLocal() as session:
        stmt = (
            pg_insert(User)
            .values(id=uuid.UUID(LOCAL_USER_ID), email="local@studyos.local")
            .on_conflict_do_nothing(index_elements=["id"])
        )
        await session.execute(stmt)
        await session.commit()


@app.get("/api/v1/health", response_model=HealthOut)
async def health() -> HealthOut:
    return HealthOut(status="ok")
