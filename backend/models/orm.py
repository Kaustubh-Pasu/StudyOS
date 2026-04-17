import uuid
from datetime import date, datetime
from decimal import Decimal

import sqlalchemy as sa
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(sa.UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(sa.Text, unique=True, nullable=False)
    name: Mapped[str | None] = mapped_column(sa.Text)
    created_at: Mapped[datetime] = mapped_column(sa.DateTime, server_default=sa.func.now())

    courses: Mapped[list["Course"]] = relationship("Course", back_populates="user", cascade="all, delete-orphan")
    # No delete-orphan here: StudyDay has multiple parents (user, course, topic).
    # Deletion is handled by DB ON DELETE CASCADE on all three FKs.
    study_days: Mapped[list["StudyDay"]] = relationship("StudyDay", back_populates="user", cascade="save-update, merge")


class Course(Base):
    __tablename__ = "courses"

    id: Mapped[uuid.UUID] = mapped_column(sa.UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(sa.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    name: Mapped[str] = mapped_column(sa.Text, nullable=False)
    semester: Mapped[str | None] = mapped_column(sa.Text)
    color: Mapped[str] = mapped_column(sa.Text, server_default="#6366f1")
    created_at: Mapped[datetime] = mapped_column(sa.DateTime, server_default=sa.func.now())

    user: Mapped["User"] = relationship("User", back_populates="courses")
    topics: Mapped[list["Topic"]] = relationship("Topic", back_populates="course", cascade="all, delete-orphan")
    deadlines: Mapped[list["Deadline"]] = relationship("Deadline", back_populates="course", cascade="all, delete-orphan")
    # No delete-orphan: StudyDay has multiple parents; DB cascade handles deletion.
    study_days: Mapped[list["StudyDay"]] = relationship("StudyDay", back_populates="course", cascade="save-update, merge")
    grades: Mapped[list["Grade"]] = relationship("Grade", back_populates="course", cascade="all, delete-orphan")


class Topic(Base):
    __tablename__ = "topics"

    id: Mapped[uuid.UUID] = mapped_column(sa.UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    course_id: Mapped[uuid.UUID] = mapped_column(sa.UUID(as_uuid=True), sa.ForeignKey("courses.id", ondelete="CASCADE"), nullable=False)
    name: Mapped[str] = mapped_column(sa.Text, nullable=False)
    week_number: Mapped[int | None] = mapped_column(sa.Integer)
    priority: Mapped[int] = mapped_column(sa.Integer, server_default="1")

    course: Mapped["Course"] = relationship("Course", back_populates="topics")
    study_days: Mapped[list["StudyDay"]] = relationship("StudyDay", back_populates="topic")


class Deadline(Base):
    __tablename__ = "deadlines"

    id: Mapped[uuid.UUID] = mapped_column(sa.UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    course_id: Mapped[uuid.UUID] = mapped_column(sa.UUID(as_uuid=True), sa.ForeignKey("courses.id", ondelete="CASCADE"), nullable=False)
    title: Mapped[str] = mapped_column(sa.Text, nullable=False)
    due_date: Mapped[date] = mapped_column(sa.Date, nullable=False)
    type: Mapped[str] = mapped_column(sa.Text, nullable=False)

    course: Mapped["Course"] = relationship("Course", back_populates="deadlines")


class StudyDay(Base):
    __tablename__ = "study_days"

    id: Mapped[uuid.UUID] = mapped_column(sa.UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(sa.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    course_id: Mapped[uuid.UUID] = mapped_column(sa.UUID(as_uuid=True), sa.ForeignKey("courses.id", ondelete="CASCADE"), nullable=False)
    topic_id: Mapped[uuid.UUID] = mapped_column(sa.UUID(as_uuid=True), sa.ForeignKey("topics.id", ondelete="CASCADE"), nullable=False)
    date: Mapped[date] = mapped_column(sa.Date, nullable=False)
    completed: Mapped[bool] = mapped_column(sa.Boolean, server_default="false")
    skipped: Mapped[bool] = mapped_column(sa.Boolean, server_default="false")
    created_at: Mapped[datetime] = mapped_column(sa.DateTime, server_default=sa.func.now())

    user: Mapped["User"] = relationship("User", back_populates="study_days")
    course: Mapped["Course"] = relationship("Course", back_populates="study_days")
    topic: Mapped["Topic"] = relationship("Topic", back_populates="study_days")


class Grade(Base):
    __tablename__ = "grades"

    id: Mapped[uuid.UUID] = mapped_column(sa.UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    course_id: Mapped[uuid.UUID] = mapped_column(sa.UUID(as_uuid=True), sa.ForeignKey("courses.id", ondelete="CASCADE"), nullable=False)
    assignment: Mapped[str] = mapped_column(sa.Text, nullable=False)
    score: Mapped[Decimal | None] = mapped_column(sa.Numeric)
    max_score: Mapped[Decimal | None] = mapped_column(sa.Numeric)
    weight: Mapped[Decimal | None] = mapped_column(sa.Numeric)
    submitted_at: Mapped[date | None] = mapped_column(sa.Date)
    created_at: Mapped[datetime] = mapped_column(sa.DateTime, server_default=sa.func.now())

    course: Mapped["Course"] = relationship("Course", back_populates="grades")


class ChatMessage(Base):
    __tablename__ = "chat_messages"

    id: Mapped[uuid.UUID] = mapped_column(sa.UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    conversation_id: Mapped[str] = mapped_column(sa.Text, nullable=False, server_default="default")
    role: Mapped[str] = mapped_column(sa.Text, nullable=False)
    content: Mapped[str] = mapped_column(sa.Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(sa.DateTime, server_default=sa.func.now())
