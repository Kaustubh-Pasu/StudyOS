from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.config import settings
from backend.models.schemas import HealthOut
from backend.routers import auth, courses, plan, topics, upload

app = FastAPI(title="StudyOS API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.frontend_url, "http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router, prefix="/api/v1")
app.include_router(courses.router, prefix="/api/v1")
app.include_router(upload.router, prefix="/api/v1")
app.include_router(topics.router, prefix="/api/v1")
app.include_router(plan.router, prefix="/api/v1")


@app.get("/api/v1/health", response_model=HealthOut)
async def health() -> HealthOut:
    return HealthOut(status="ok")
