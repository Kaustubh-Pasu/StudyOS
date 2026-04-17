from __future__ import annotations

import uuid
from datetime import date as Date, datetime

from pydantic import BaseModel, ConfigDict


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    email: str
    name: str | None


class CourseCreate(BaseModel):
    name: str
    semester: str | None = None
    color: str = "#6366f1"


class CourseOut(BaseModel):
    # No from_attributes — topic_count is computed by the router, not an ORM attribute.
    # Callers must construct this explicitly: CourseOut(id=..., topic_count=count, ...)
    id: uuid.UUID
    name: str
    semester: str | None
    color: str
    topic_count: int
    created_at: datetime


class TopicOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    course_id: uuid.UUID
    name: str
    week_number: int | None
    priority: int


class DeadlineOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    course_id: uuid.UUID
    title: str
    due_date: Date
    type: str


class UploadResult(BaseModel):
    topics: list[TopicOut]
    deadlines: list[DeadlineOut]
    plan_generated: bool


class TopicBrief(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    name: str


class CourseBrief(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    name: str
    color: str


class StudyDayOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    date: Date
    completed: bool
    skipped: bool
    topic: TopicBrief
    course: CourseBrief


class StudyDayUpdate(BaseModel):
    completed: bool | None = None
    skipped: bool | None = None
    date: Date | None = None


class HealthOut(BaseModel):
    status: str


class ChatMessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    conversation_id: str
    role: str
    content: str
    created_at: datetime


class ScheduleAction(BaseModel):
    type: str  # "reschedule" | "skip" | "mark_complete"
    study_day_id: uuid.UUID
    new_date: Date | None = None


class ChatRequest(BaseModel):
    message: str
    conversation_id: str = "default"


class ChatResponse(BaseModel):
    response: str
    actions: list[ScheduleAction] = []
    conversation_id: str
