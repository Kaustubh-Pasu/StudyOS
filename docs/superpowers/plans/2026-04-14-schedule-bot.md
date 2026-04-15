# Schedule Bot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an in-app chat widget that lets students adjust their study schedule using plain language, with a preview-before-apply flow and in-session conversation memory.

**Architecture:** A floating Client Component (`ScheduleBot`) holds `messages[]` in React state and sends full history to `POST /api/v1/bot/preview` on each message. The backend calls Claude to parse intent and return proposed changes as structured JSON. The user confirms or cancels; confirmed changes are sent to `POST /api/v1/bot/apply`, which reuses the existing skip/reschedule logic from the plan router. History is discarded when the widget closes — nothing is persisted.

**Tech Stack:** FastAPI, SQLAlchemy async, Anthropic SDK, Pydantic v2, Next.js 14 App Router, shadcn/ui, Tailwind CSS, lucide-react, pytest, pytest-mock

---

## File Map

| Action | Path | Responsibility |
|---|---|---|
| **Create** | `backend/tests/__init__.py` | Makes `tests/` a package |
| **Create** | `backend/tests/conftest.py` | Shared fixtures: mock user, mock session, TestClient |
| **Create** | `backend/tests/test_bot.py` | All backend tests for bot schemas and endpoints |
| **Create** | `backend/routers/bot.py` | `/bot/preview` and `/bot/apply` endpoints |
| **Create** | `frontend/components/schedule-bot.tsx` | Floating chat widget (Client Component) |
| **Modify** | `backend/models/schemas.py` | Add 7 bot-specific Pydantic models |
| **Modify** | `backend/services/claude.py` | Add `BOT_SCHEDULE_PROMPT` and `parse_schedule_adjustment()` |
| **Modify** | `backend/main.py` | Import and register `bot` router |
| **Modify** | `frontend/lib/types.ts` | Add `BotMessage`, `ScheduleChange`, `BotPreviewResponse`, `BotApplyResponse` |
| **Modify** | `frontend/lib/api.ts` | Add `api.bot.preview()` and `api.bot.apply()` |
| **Modify** | `frontend/app/dashboard/page.tsx` | Mount `<ScheduleBot initialPlan={todayPlan} />` |

---

## Task 1: Install test dependencies

**Files:**
- Modify: `backend/requirements.txt`

- [ ] **Step 1: Install pytest packages into the venv**

```bash
cd backend && source venv/bin/activate
pip install pytest==8.3.5 pytest-asyncio==0.24.0 pytest-mock==3.14.0
```

Expected: `Successfully installed pytest-8.3.5 pytest-asyncio-0.24.0 pytest-mock-3.14.0` (versions may vary)

- [ ] **Step 2: Save to requirements.txt**

```bash
pip freeze | grep -E "^(pytest|anyio)" >> requirements.txt
```

- [ ] **Step 3: Verify pytest is runnable**

```bash
cd backend && python -m pytest --version
```

Expected output: `pytest 8.x.x`

- [ ] **Step 4: Commit**

```bash
git add backend/requirements.txt
git commit -m "chore: add pytest, pytest-asyncio, pytest-mock for backend tests"
```

---

## Task 2: Test infrastructure (conftest + empty test file)

**Files:**
- Create: `backend/tests/__init__.py`
- Create: `backend/tests/conftest.py`
- Create: `backend/tests/test_bot.py`

- [ ] **Step 1: Create the tests package**

Create `backend/tests/__init__.py` as an empty file.

- [ ] **Step 2: Create conftest.py**

Create `backend/tests/conftest.py`:

```python
import uuid
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi.testclient import TestClient

from backend.db.connection import get_session
from backend.main import app
from backend.middleware.auth import get_current_user
from backend.models.orm import User

MOCK_USER_ID = uuid.UUID("00000000-0000-0000-0000-000000000001")


@pytest.fixture
def mock_user() -> User:
    user = User.__new__(User)
    user.id = MOCK_USER_ID
    user.email = "test@example.com"
    user.name = "Test User"
    return user


@pytest.fixture
def mock_session() -> AsyncMock:
    return AsyncMock()


@pytest.fixture
def client(mock_user: User, mock_session: AsyncMock):
    async def override_session():
        yield mock_session

    app.dependency_overrides[get_current_user] = lambda: mock_user
    app.dependency_overrides[get_session] = override_session
    yield TestClient(app)
    app.dependency_overrides.clear()
```

- [ ] **Step 3: Create a placeholder test file to verify the setup works**

Create `backend/tests/test_bot.py`:

```python
def test_placeholder():
    pass
```

- [ ] **Step 4: Run to confirm the setup works**

```bash
cd backend && python -m pytest tests/test_bot.py -v
```

Expected:
```
tests/test_bot.py::test_placeholder PASSED
1 passed in 0.XXs
```

- [ ] **Step 5: Commit**

```bash
git add backend/tests/
git commit -m "test: add pytest infrastructure (conftest, test package)"
```

---

## Task 3: Bot Pydantic schemas

**Files:**
- Modify: `backend/models/schemas.py`
- Modify: `backend/tests/test_bot.py`

- [ ] **Step 1: Write the failing schema tests**

Replace `backend/tests/test_bot.py` with:

```python
import uuid
from datetime import date, timedelta

import pytest

from backend.models.schemas import (
    BotApplyRequest,
    BotApplyResponse,
    BotMessage,
    BotPreviewRequest,
    BotPreviewResponse,
    BotStudyDayBrief,
    ScheduleChange,
)

STUDY_DAY_ID = uuid.UUID("aaaaaaaa-0000-0000-0000-000000000001")
TOMORROW = (date.today() + timedelta(days=1)).isoformat()


def test_bot_message_user_role():
    msg = BotMessage(role="user", content="I can't study Thursday")
    assert msg.role == "user"
    assert msg.content == "I can't study Thursday"


def test_bot_message_bot_role():
    msg = BotMessage(role="bot", content="Here is what will change.")
    assert msg.role == "bot"


def test_schedule_change_skip():
    change = ScheduleChange(study_day_id=STUDY_DAY_ID, action="skip", new_date=None)
    assert change.action == "skip"
    assert change.new_date is None


def test_schedule_change_reschedule():
    change = ScheduleChange(
        study_day_id=STUDY_DAY_ID,
        action="reschedule",
        new_date=date.fromisoformat(TOMORROW),
    )
    assert change.action == "reschedule"
    assert change.new_date == date.fromisoformat(TOMORROW)


def test_bot_preview_request_valid():
    req = BotPreviewRequest(
        messages=[BotMessage(role="user", content="Skip Friday")],
        current_plan=[
            BotStudyDayBrief(
                id=STUDY_DAY_ID,
                date=date.fromisoformat(TOMORROW),
                topic={"name": "Binary Trees"},
                course={"name": "CS 1114"},
            )
        ],
    )
    assert len(req.messages) == 1
    assert len(req.current_plan) == 1


def test_bot_preview_response_with_changes():
    res = BotPreviewResponse(
        intent="skip_days",
        preview_text="1 session on Friday will be moved.",
        changes=[
            ScheduleChange(study_day_id=STUDY_DAY_ID, action="skip", new_date=None)
        ],
        clarification_needed=None,
    )
    assert res.intent == "skip_days"
    assert res.clarification_needed is None


def test_bot_preview_response_with_clarification():
    res = BotPreviewResponse(
        intent="unclear",
        preview_text="",
        changes=[],
        clarification_needed="Which day can't you study?",
    )
    assert res.clarification_needed == "Which day can't you study?"
    assert res.changes == []


def test_bot_apply_response():
    res = BotApplyResponse(updated=3)
    assert res.updated == 3
```

- [ ] **Step 2: Run to confirm they fail**

```bash
cd backend && python -m pytest tests/test_bot.py -v
```

Expected: `ImportError` — schemas not defined yet.

- [ ] **Step 3: Add bot schemas to schemas.py**

Open `backend/models/schemas.py` and add the following block at the end of the file (after `HealthOut`):

```python
# ── Bot / schedule assistant ───────────────────────────────────────────────

class BotMessage(BaseModel):
    role: Literal["user", "bot"]
    content: str


class _BotTopicBrief(BaseModel):
    name: str


class _BotCourseBrief(BaseModel):
    name: str


class BotStudyDayBrief(BaseModel):
    id: uuid.UUID
    date: date
    topic: _BotTopicBrief
    course: _BotCourseBrief


class ScheduleChange(BaseModel):
    study_day_id: uuid.UUID
    action: Literal["skip", "reschedule"]
    new_date: date | None = None


class BotPreviewRequest(BaseModel):
    messages: list[BotMessage]
    current_plan: list[BotStudyDayBrief]


class BotPreviewResponse(BaseModel):
    intent: Literal["skip_days", "block_range", "swap_topic", "unclear"]
    preview_text: str
    changes: list[ScheduleChange]
    clarification_needed: str | None = None


class BotApplyRequest(BaseModel):
    changes: list[ScheduleChange]


class BotApplyResponse(BaseModel):
    updated: int
```

You also need to add `Literal` to the imports at the top of `schemas.py`. The current import line is:

```python
from pydantic import BaseModel, ConfigDict
```

Change it to:

```python
from typing import Literal

from pydantic import BaseModel, ConfigDict
```

- [ ] **Step 4: Run tests — expect them to pass**

```bash
cd backend && python -m pytest tests/test_bot.py -v
```

Expected:
```
tests/test_bot.py::test_bot_message_user_role PASSED
tests/test_bot.py::test_bot_message_bot_role PASSED
tests/test_bot.py::test_schedule_change_skip PASSED
tests/test_bot.py::test_schedule_change_reschedule PASSED
tests/test_bot.py::test_bot_preview_request_valid PASSED
tests/test_bot.py::test_bot_preview_response_with_changes PASSED
tests/test_bot.py::test_bot_preview_response_with_clarification PASSED
tests/test_bot.py::test_bot_apply_response PASSED
8 passed
```

- [ ] **Step 5: Commit**

```bash
git add backend/models/schemas.py backend/tests/test_bot.py
git commit -m "feat: add bot Pydantic schemas (BotMessage, ScheduleChange, BotPreviewRequest/Response, BotApplyRequest/Response)"
```

---

## Task 4: Claude prompt and parse_schedule_adjustment()

**Files:**
- Modify: `backend/services/claude.py`
- Modify: `backend/tests/test_bot.py`

- [ ] **Step 1: Add Claude function tests to test_bot.py**

Append the following to `backend/tests/test_bot.py`:

```python
# ── Claude service tests ──────────────────────────────────────────────────

from unittest.mock import AsyncMock, patch


@pytest.mark.asyncio
async def test_parse_schedule_adjustment_returns_dict():
    mock_response = {
        "intent": "skip_days",
        "preview_text": "2 sessions will be moved.",
        "changes": [{"study_day_id": str(STUDY_DAY_ID), "action": "skip", "new_date": None}],
        "clarification_needed": None,
    }
    with patch(
        "backend.services.claude._call_claude_json",
        new_callable=AsyncMock,
        return_value=mock_response,
    ):
        from backend.services.claude import parse_schedule_adjustment

        result = await parse_schedule_adjustment(
            messages=[{"role": "user", "content": "Skip Thursday"}],
            current_plan=[
                {
                    "id": str(STUDY_DAY_ID),
                    "date": TOMORROW,
                    "topic": {"name": "Binary Trees"},
                    "course": {"name": "CS 1114"},
                }
            ],
        )
    assert result["intent"] == "skip_days"
    assert isinstance(result["changes"], list)


@pytest.mark.asyncio
async def test_parse_schedule_adjustment_raises_on_missing_intent():
    with patch(
        "backend.services.claude._call_claude_json",
        new_callable=AsyncMock,
        return_value={"not_intent": "oops"},
    ):
        from backend.services.claude import parse_schedule_adjustment

        with pytest.raises(ValueError, match="intent"):
            await parse_schedule_adjustment(
                messages=[{"role": "user", "content": "Skip Thursday"}],
                current_plan=[],
            )
```

- [ ] **Step 2: Add `asyncio_mode` config so pytest-asyncio finds async tests**

Create `backend/pytest.ini`:

```ini
[pytest]
asyncio_mode = auto
testpaths = tests
```

- [ ] **Step 3: Run to confirm new tests fail**

```bash
cd backend && python -m pytest tests/test_bot.py -v -k "parse_schedule"
```

Expected: `ImportError` — function not defined yet.

- [ ] **Step 4: Add BOT_SCHEDULE_PROMPT and parse_schedule_adjustment() to claude.py**

Open `backend/services/claude.py` and add the following after the `generate_digest` function (at the end of the file):

```python
BOT_SCHEDULE_PROMPT = """\
You are a study schedule assistant. A student wants to adjust their study plan.
Analyze the conversation and return a proposed schedule change as JSON.

Conversation history:
{history}

Current study plan (next 30 days):
{current_plan}

Return ONLY valid JSON — no markdown, no explanation:
{{
  "intent": "skip_days" | "block_range" | "swap_topic" | "unclear",
  "preview_text": "one sentence describing what will change",
  "changes": [
    {{
      "study_day_id": "uuid string",
      "action": "skip" | "reschedule",
      "new_date": "YYYY-MM-DD or null if action is skip"
    }}
  ],
  "clarification_needed": "follow-up question for the student, or null if intent is clear"
}}

Rules:
- If intent is unclear, set clarification_needed to a follow-up question and return an empty changes array.
- For block_range: mark all study days in the stated range as skip and redistribute their topics to the next available days after the range ends.
- For swap_topic: find the two matching study_day rows and exchange their dates.
- Never schedule on Sundays (weekday index 6).
- Never schedule in the past.
- Only use study_day_id values that appear in the current study plan above.
"""


async def parse_schedule_adjustment(
    messages: list[dict],
    current_plan: list[dict],
) -> dict:
    """Parse a natural-language schedule adjustment request into structured changes."""
    history_text = "\n".join(
        f"{m['role'].upper()}: {m['content']}" for m in messages
    )
    prompt = BOT_SCHEDULE_PROMPT.format(
        history=history_text,
        current_plan=json.dumps(current_plan, indent=2),
    )
    result = await _call_claude_json(prompt)
    if not isinstance(result, dict) or "intent" not in result:
        raise ValueError(
            f"Claude bot response missing required 'intent' key. Got: {result}"
        )
    return result
```

- [ ] **Step 5: Run all tests — expect them all to pass**

```bash
cd backend && python -m pytest tests/test_bot.py -v
```

Expected: all 10 tests pass.

- [ ] **Step 6: Commit**

```bash
git add backend/services/claude.py backend/tests/test_bot.py backend/pytest.ini
git commit -m "feat: add BOT_SCHEDULE_PROMPT and parse_schedule_adjustment() to claude service"
```

---

## Task 5: /bot/preview and /bot/apply endpoints

**Files:**
- Create: `backend/routers/bot.py`
- Modify: `backend/tests/test_bot.py`

- [ ] **Step 1: Add endpoint tests to test_bot.py**

Append to `backend/tests/test_bot.py`:

```python
# ── Endpoint tests ────────────────────────────────────────────────────────

from unittest.mock import MagicMock
from fastapi.testclient import TestClient
from backend.models.orm import StudyDay as StudyDayORM


MOCK_USER_ID = uuid.UUID("00000000-0000-0000-0000-000000000001")


def test_preview_returns_changes(client: TestClient):
    mock_result = {
        "intent": "skip_days",
        "preview_text": "2 sessions on Thursday will be moved to next week.",
        "changes": [
            {"study_day_id": str(STUDY_DAY_ID), "action": "skip", "new_date": None}
        ],
        "clarification_needed": None,
    }
    with patch(
        "backend.routers.bot.claude.parse_schedule_adjustment",
        new_callable=AsyncMock,
        return_value=mock_result,
    ):
        res = client.post(
            "/api/v1/bot/preview",
            json={
                "messages": [{"role": "user", "content": "Skip Thursday"}],
                "current_plan": [
                    {
                        "id": str(STUDY_DAY_ID),
                        "date": TOMORROW,
                        "topic": {"name": "Binary Trees"},
                        "course": {"name": "CS 1114"},
                    }
                ],
            },
        )
    assert res.status_code == 200
    body = res.json()
    assert body["intent"] == "skip_days"
    assert body["clarification_needed"] is None
    assert len(body["changes"]) == 1


def test_preview_returns_clarification(client: TestClient):
    mock_result = {
        "intent": "unclear",
        "preview_text": "",
        "changes": [],
        "clarification_needed": "Which day can't you study?",
    }
    with patch(
        "backend.routers.bot.claude.parse_schedule_adjustment",
        new_callable=AsyncMock,
        return_value=mock_result,
    ):
        res = client.post(
            "/api/v1/bot/preview",
            json={
                "messages": [{"role": "user", "content": "I'm busy"}],
                "current_plan": [],
            },
        )
    assert res.status_code == 200
    body = res.json()
    assert body["clarification_needed"] == "Which day can't you study?"
    assert body["changes"] == []


def _make_mock_study_day(mock_session: AsyncMock) -> MagicMock:
    """Set up mock_session.execute to return a single StudyDay-like object."""
    mock_sd = MagicMock(spec=StudyDayORM)
    mock_sd.id = STUDY_DAY_ID
    mock_sd.user_id = MOCK_USER_ID
    mock_sd.skipped = False
    mock_sd.date = date.today()
    mock_result = MagicMock()
    mock_result.scalar_one_or_none.return_value = mock_sd
    mock_session.execute = AsyncMock(return_value=mock_result)
    mock_session.commit = AsyncMock()
    mock_session.refresh = AsyncMock()
    return mock_sd


def test_apply_reschedule_updates_date(client: TestClient, mock_session: AsyncMock):
    mock_sd = _make_mock_study_day(mock_session)
    future_date = (date.today() + timedelta(days=3)).isoformat()

    res = client.post(
        "/api/v1/bot/apply",
        json={
            "changes": [
                {
                    "study_day_id": str(STUDY_DAY_ID),
                    "action": "reschedule",
                    "new_date": future_date,
                }
            ]
        },
    )
    assert res.status_code == 200
    assert res.json()["updated"] == 1
    assert mock_sd.date == date.fromisoformat(future_date)


def test_apply_rejects_past_date(client: TestClient, mock_session: AsyncMock):
    _make_mock_study_day(mock_session)
    past_date = (date.today() - timedelta(days=1)).isoformat()

    res = client.post(
        "/api/v1/bot/apply",
        json={
            "changes": [
                {
                    "study_day_id": str(STUDY_DAY_ID),
                    "action": "reschedule",
                    "new_date": past_date,
                }
            ]
        },
    )
    assert res.status_code == 400
    assert "past" in res.json()["detail"]


def test_apply_rejects_sunday(client: TestClient, mock_session: AsyncMock):
    _make_mock_study_day(mock_session)
    today = date.today()
    days_until_sunday = (6 - today.weekday()) % 7 or 7
    next_sunday = (today + timedelta(days=days_until_sunday)).isoformat()

    res = client.post(
        "/api/v1/bot/apply",
        json={
            "changes": [
                {
                    "study_day_id": str(STUDY_DAY_ID),
                    "action": "reschedule",
                    "new_date": next_sunday,
                }
            ]
        },
    )
    assert res.status_code == 400
    assert "Sunday" in res.json()["detail"]


def test_apply_study_day_not_found(client: TestClient, mock_session: AsyncMock):
    mock_result = MagicMock()
    mock_result.scalar_one_or_none.return_value = None
    mock_session.execute = AsyncMock(return_value=mock_result)

    res = client.post(
        "/api/v1/bot/apply",
        json={
            "changes": [
                {"study_day_id": str(STUDY_DAY_ID), "action": "skip", "new_date": None}
            ]
        },
    )
    assert res.status_code == 404
```

- [ ] **Step 2: Run to confirm the endpoint tests fail**

```bash
cd backend && python -m pytest tests/test_bot.py -v -k "preview or apply"
```

Expected: failures — router not registered yet.

- [ ] **Step 3: Create backend/routers/bot.py**

```python
import uuid
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from backend.db.connection import get_session
from backend.middleware.auth import get_current_user
from backend.models.orm import StudyDay, User
from backend.models.schemas import (
    BotApplyRequest,
    BotApplyResponse,
    BotPreviewRequest,
    BotPreviewResponse,
)
from backend.services import claude, plan_generator

router = APIRouter(tags=["bot"])


@router.post("/bot/preview", response_model=BotPreviewResponse)
async def bot_preview(
    body: BotPreviewRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> BotPreviewResponse:
    history = [{"role": m.role, "content": m.content} for m in body.messages]
    current_plan = [
        {
            "id": str(p.id),
            "date": str(p.date),
            "topic": {"name": p.topic.name},
            "course": {"name": p.course.name},
        }
        for p in body.current_plan
    ]
    result = await claude.parse_schedule_adjustment(history, current_plan)
    return BotPreviewResponse(**result)


@router.post("/bot/apply", response_model=BotApplyResponse)
async def bot_apply(
    body: BotApplyRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> BotApplyResponse:
    today = date.today()
    updated = 0

    for change in body.changes:
        result = await session.execute(
            select(StudyDay)
            .where(
                StudyDay.id == change.study_day_id,
                StudyDay.user_id == current_user.id,
            )
            .options(selectinload(StudyDay.topic), selectinload(StudyDay.course))
        )
        study_day = result.scalar_one_or_none()
        if study_day is None:
            raise HTTPException(
                status_code=404,
                detail=f"Study day {change.study_day_id} not found",
            )

        if change.action == "skip":
            was_skipped = study_day.skipped
            study_day.skipped = True
            if not was_skipped:
                await session.commit()
                await session.refresh(study_day)
                await plan_generator.redistribute_skipped(session, study_day)

        elif change.action == "reschedule":
            if change.new_date is None:
                raise HTTPException(
                    status_code=400,
                    detail="new_date is required for reschedule action",
                )
            if change.new_date < today:
                raise HTTPException(
                    status_code=400,
                    detail="Cannot reschedule to a date in the past",
                )
            if change.new_date.weekday() == 6:
                raise HTTPException(
                    status_code=400,
                    detail="Cannot reschedule to a Sunday",
                )
            study_day.date = change.new_date
            await session.commit()

        updated += 1

    return BotApplyResponse(updated=updated)
```

- [ ] **Step 4: Run all tests — expect them all to pass**

```bash
cd backend && python -m pytest tests/test_bot.py -v
```

Expected: all 16 tests pass.

- [ ] **Step 5: Commit**

```bash
git add backend/routers/bot.py backend/tests/test_bot.py
git commit -m "feat: add /bot/preview and /bot/apply endpoints"
```

---

## Task 6: Register bot router in main.py

**Files:**
- Modify: `backend/main.py`

- [ ] **Step 1: Add the bot router import and registration**

Open `backend/main.py`. The current import line is:

```python
from backend.routers import auth, courses, plan, topics, upload
```

Change it to:

```python
from backend.routers import auth, bot, courses, plan, topics, upload
```

Then after the last `app.include_router(...)` line (currently `app.include_router(plan.router, prefix="/api/v1")`), add:

```python
app.include_router(bot.router, prefix="/api/v1")
```

- [ ] **Step 2: Run the full test suite to confirm nothing broke**

```bash
cd backend && python -m pytest tests/ -v
```

Expected: all 16 tests pass.

- [ ] **Step 3: Start the dev server and confirm the new routes appear in the docs**

```bash
cd backend && uvicorn main:app --reload --port 8000
```

Visit `http://localhost:8000/docs` and confirm `POST /api/v1/bot/preview` and `POST /api/v1/bot/apply` appear under the "bot" tag.

Stop the server with Ctrl+C.

- [ ] **Step 4: Commit**

```bash
git add backend/main.py
git commit -m "feat: register bot router in FastAPI app"
```

---

## Task 7: Frontend types

**Files:**
- Modify: `frontend/lib/types.ts`

- [ ] **Step 1: Add bot types to types.ts**

Open `frontend/lib/types.ts` and append the following block at the end of the file:

```ts
export type BotMessage = {
  role: 'user' | 'bot'
  content: string
}

export type ScheduleChange = {
  study_day_id: string
  action: 'skip' | 'reschedule'
  new_date: string | null
}

export type BotPreviewResponse = {
  intent: 'skip_days' | 'block_range' | 'swap_topic' | 'unclear'
  preview_text: string
  changes: ScheduleChange[]
  clarification_needed: string | null
}

export type BotApplyResponse = {
  updated: number
}
```

- [ ] **Step 2: Confirm TypeScript is happy**

```bash
cd frontend && npx tsc --noEmit
```

Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add frontend/lib/types.ts
git commit -m "feat: add BotMessage, ScheduleChange, BotPreviewResponse, BotApplyResponse types"
```

---

## Task 8: Frontend API functions

**Files:**
- Modify: `frontend/lib/api.ts`

- [ ] **Step 1: Add bot imports to api.ts**

Open `frontend/lib/api.ts`. The current import from `@/lib/types` is:

```ts
import type {
  ApiError,
  Course,
  CreateCourseBody,
  Deadline,
  StudyDay,
  StudyDayUpdate,
  Topic,
  UploadResult,
  UserOut,
} from '@/lib/types'
```

Change it to:

```ts
import type {
  ApiError,
  BotApplyResponse,
  BotMessage,
  BotPreviewResponse,
  Course,
  CreateCourseBody,
  Deadline,
  ScheduleChange,
  StudyDay,
  StudyDayUpdate,
  Topic,
  UploadResult,
  UserOut,
} from '@/lib/types'
```

- [ ] **Step 2: Add the bot namespace to the api object**

Open `frontend/lib/api.ts`. The current export ends with:

```ts
  plan: {
    today: () => get<StudyDay[]>('/plan/today'),
    week: () => get<StudyDay[]>('/plan/week'),
    update: (id: string, body: StudyDayUpdate) =>
      patch<StudyDay>(`/plan/${id}`, body),
  },
}
```

Change it to:

```ts
  plan: {
    today: () => get<StudyDay[]>('/plan/today'),
    week: () => get<StudyDay[]>('/plan/week'),
    update: (id: string, body: StudyDayUpdate) =>
      patch<StudyDay>(`/plan/${id}`, body),
  },
  bot: {
    preview: (messages: BotMessage[], currentPlan: StudyDay[]) =>
      post<BotPreviewResponse>('/bot/preview', {
        messages,
        current_plan: currentPlan,
      }),
    apply: (changes: ScheduleChange[]) =>
      post<BotApplyResponse>('/bot/apply', { changes }),
  },
}
```

- [ ] **Step 3: Confirm TypeScript is happy**

```bash
cd frontend && npx tsc --noEmit
```

Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add frontend/lib/api.ts
git commit -m "feat: add api.bot.preview() and api.bot.apply() to API client"
```

---

## Task 9: ScheduleBot component

**Files:**
- Create: `frontend/components/schedule-bot.tsx`

- [ ] **Step 1: Create the component**

Create `frontend/components/schedule-bot.tsx`:

```tsx
'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { MessageSquare, Send, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/api'
import type { BotMessage, ScheduleChange, StudyDay } from '@/lib/types'

type ChatMessage = {
  role: 'user' | 'bot'
  content: string
  preview?: {
    changes: ScheduleChange[]
  }
}

interface ScheduleBotProps {
  initialPlan: StudyDay[]
}

export function ScheduleBot({ initialPlan }: ScheduleBotProps) {
  const router = useRouter()
  const [isOpen, setIsOpen] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)

  function handleClose() {
    setIsOpen(false)
    setMessages([])
  }

  function scrollToBottom() {
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 50)
  }

  async function handleSend() {
    const text = input.trim()
    if (!text || isLoading) return

    const userMsg: ChatMessage = { role: 'user', content: text }
    const next = [...messages, userMsg]
    setMessages(next)
    setInput('')
    setIsLoading(true)

    const history: BotMessage[] = next.map((m) => ({ role: m.role, content: m.content }))

    try {
      const res = await api.bot.preview(history, initialPlan)
      if (res.clarification_needed) {
        setMessages([...next, { role: 'bot', content: res.clarification_needed }])
      } else {
        setMessages([
          ...next,
          {
            role: 'bot',
            content: res.preview_text,
            preview: { changes: res.changes },
          },
        ])
      }
    } catch {
      setMessages([...next, { role: 'bot', content: 'Something went wrong — please try again.' }])
    } finally {
      setIsLoading(false)
      scrollToBottom()
    }
  }

  async function handleConfirm(changes: ScheduleChange[], index: number) {
    try {
      const res = await api.bot.apply(changes)
      setMessages((prev) => [
        ...prev.map((m, i) => (i === index ? { ...m, preview: undefined } : m)),
        {
          role: 'bot' as const,
          content: `Done — ${res.updated} session${res.updated !== 1 ? 's' : ''} updated.`,
        },
      ])
      router.refresh()
    } catch {
      setMessages((prev) => [
        ...prev,
        { role: 'bot' as const, content: 'Failed to apply changes — please try again.' },
      ])
    }
    scrollToBottom()
  }

  function handleCancel(index: number) {
    setMessages((prev) => [
      ...prev.map((m, i) => (i === index ? { ...m, preview: undefined } : m)),
      { role: 'bot' as const, content: 'Okay, no changes made.' },
    ])
  }

  return (
    <>
      {/* Floating toggle button */}
      <button
        onClick={() => (isOpen ? handleClose() : setIsOpen(true))}
        className="fixed bottom-6 right-6 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-indigo-600 text-white shadow-lg hover:bg-indigo-700 transition-colors"
        aria-label={isOpen ? 'Close schedule assistant' : 'Open schedule assistant'}
      >
        {isOpen ? <X className="h-5 w-5" /> : <MessageSquare className="h-5 w-5" />}
      </button>

      {/* Chat panel */}
      {isOpen && (
        <div className="fixed bottom-24 right-6 z-50 flex w-96 flex-col rounded-xl border bg-white shadow-2xl">
          <div className="border-b px-4 py-3">
            <span className="text-sm font-semibold">Schedule Assistant</span>
          </div>

          <div className="flex max-h-80 flex-col gap-3 overflow-y-auto p-4">
            {messages.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Tell me about days you can&apos;t study or topics you want to move.
              </p>
            )}
            {messages.map((m, i) => (
              <div
                key={i}
                className={`flex flex-col gap-1 ${m.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[75%] rounded-lg px-3 py-2 text-sm ${
                    m.role === 'user'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-muted text-foreground'
                  }`}
                >
                  {m.content}
                </div>
                {m.preview && (
                  <div className="flex gap-2 mt-1">
                    <Button size="sm" onClick={() => handleConfirm(m.preview!.changes, i)}>
                      Confirm
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => handleCancel(i)}>
                      Cancel
                    </Button>
                  </div>
                )}
              </div>
            ))}
            {isLoading && (
              <p className="text-sm text-muted-foreground animate-pulse">Thinking…</p>
            )}
            <div ref={bottomRef} />
          </div>

          <div className="flex gap-2 border-t p-3">
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSend()}
              placeholder="e.g. I can't study Thursday"
              className="text-sm"
              disabled={isLoading}
            />
            <Button
              size="sm"
              onClick={handleSend}
              disabled={isLoading || !input.trim()}
              aria-label="Send message"
            >
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </>
  )
}
```

- [ ] **Step 2: Confirm TypeScript is happy**

```bash
cd frontend && npx tsc --noEmit
```

Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add frontend/components/schedule-bot.tsx
git commit -m "feat: add ScheduleBot floating chat widget component"
```

---

## Task 10: Mount ScheduleBot in the dashboard

**Files:**
- Modify: `frontend/app/dashboard/page.tsx`

- [ ] **Step 1: Add the ScheduleBot import and mount it**

Open `frontend/app/dashboard/page.tsx`. The current file is:

```tsx
import { api } from '@/lib/api'
import { CourseGrid } from '@/components/course-grid'
import { TodayPanel } from '@/components/today-panel'

export default async function DashboardPage() {
  const [courses, todayPlan] = await Promise.all([
    api.courses.list(),
    api.plan.today(),
  ])

  return (
    <div className="max-w-5xl mx-auto">
      <h1 className="text-2xl font-bold text-gray-900 mb-6">Dashboard</h1>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <CourseGrid courses={courses} />
        </div>
        <div>
          <TodayPanel studyDays={todayPlan} />
        </div>
      </div>
    </div>
  )
}
```

Replace it with:

```tsx
import { api } from '@/lib/api'
import { CourseGrid } from '@/components/course-grid'
import { ScheduleBot } from '@/components/schedule-bot'
import { TodayPanel } from '@/components/today-panel'

export default async function DashboardPage() {
  const [courses, todayPlan] = await Promise.all([
    api.courses.list(),
    api.plan.today(),
  ])

  return (
    <div className="max-w-5xl mx-auto">
      <h1 className="text-2xl font-bold text-gray-900 mb-6">Dashboard</h1>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <CourseGrid courses={courses} />
        </div>
        <div>
          <TodayPanel studyDays={todayPlan} />
        </div>
      </div>
      <ScheduleBot initialPlan={todayPlan} />
    </div>
  )
}
```

- [ ] **Step 2: Confirm TypeScript is happy**

```bash
cd frontend && npx tsc --noEmit
```

Expected: no errors.

- [ ] **Step 3: Start the frontend dev server and verify the widget appears**

```bash
cd frontend && npm run dev
```

Open `http://localhost:3000/dashboard`. Confirm:
- A rounded indigo button appears fixed in the bottom-right corner
- Clicking it opens the chat panel with the placeholder text
- Clicking it again closes the panel and clears the chat
- Typing a message and pressing Enter (or clicking Send) sends it
- The "Thinking…" loading state appears while waiting
- A preview card with Confirm/Cancel appears when Claude returns changes
- Confirm applies the changes and refreshes the page plan
- Cancel dismisses the card with a "no changes made" message

Stop the server with Ctrl+C.

- [ ] **Step 4: Commit**

```bash
git add frontend/app/dashboard/page.tsx
git commit -m "feat: mount ScheduleBot on dashboard page"
```

---

## Done

All 10 tasks complete. The schedule bot is fully wired: Claude parses natural language, the preview-confirm flow prevents accidental changes, history lives in React state and is cleared on widget close, and the existing skip/reschedule logic in the plan service handles all DB writes.
