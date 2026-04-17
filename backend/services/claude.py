import json
import os
from typing import Any

import google.generativeai as genai

from backend.config import settings

GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-2.0-flash")

_client: genai.GenerativeModel | None = None


def _get_client() -> genai.GenerativeModel:
    global _client
    if _client is None:
        genai.configure(api_key=settings.gemini_api_key)
        _client = genai.GenerativeModel(GEMINI_MODEL)
    return _client


def _strip_fences(text: str) -> str:
    """Strip markdown code fences that the model sometimes adds around JSON."""
    text = text.strip()
    if text.startswith("```"):
        text = text[text.index("\n") + 1:] if "\n" in text else text[3:]
    if text.endswith("```"):
        text = text[: text.rfind("```")]
    return text.strip()


async def _call_gemini_json(prompt: str) -> Any:
    """Call Gemini and parse the response as JSON. Retries once on parse failure."""
    client = _get_client()
    for attempt in range(2):
        response = await client.generate_content_async(prompt)
        raw = response.text
        try:
            return json.loads(_strip_fences(raw))
        except json.JSONDecodeError:
            if attempt == 1:
                raise ValueError(
                    f"Gemini returned invalid JSON after 2 attempts. Raw: {raw[:200]}"
                )
    return {}  # unreachable, but satisfies type checker


SYLLABUS_PARSE_PROMPT = """\
You are a course syllabus parser. Extract all topics and deadlines from the syllabus text below.

Return ONLY a valid JSON object with this exact shape — no markdown, no explanation:
{{
  "topics": [
    {{ "name": "string", "week_number": int_or_null }}
  ],
  "deadlines": [
    {{ "title": "string", "due_date": "YYYY-MM-DD", "type": "exam|homework|project|quiz" }}
  ]
}}

Rules:
- If a due date has no year, assume the current academic year.
- If a topic has no clear week number, set week_number to null.
- For type, default to "homework" if unclear.
- Include every graded item and every major topic covered in the course.

Syllabus text:
{syllabus_text}
"""

PLAN_GENERATION_PROMPT = """\
You are a study planner. Generate a day-by-day study schedule for a college student.

Rules:
- Assign one or two topics per day, never more.
- Do not schedule sessions on Sundays.
- Increase review frequency for topics in the 2 weeks before an exam — revisit them every 2–3 days.
- Spread workload evenly. If two exams fall in the same week, balance study sessions across both courses.
- Topics with higher priority values should appear more frequently.
- Do not schedule sessions in the past (before today).

Return ONLY a valid JSON array — no markdown, no explanation:
[
  {{ "date": "YYYY-MM-DD", "topic_id": "uuid" }}
]

Topics: {topics_json}
Deadlines: {deadlines_json}
Semester start: {start_date}
Today: {today}
"""

DIGEST_PROMPT = """\
You are a friendly academic assistant. Write a short daily study digest for a college student.

Rules:
- 2–4 sentences only. No bullet points. No markdown. No greetings like "Good morning!".
- Be specific — name the actual topics and deadlines.
- If today's plan is empty, say so briefly and mention what's coming up.
- Tone: helpful and direct, not cheerful or motivational.

Today's study plan: {today_plan}
Upcoming deadlines (next 7 days): {upcoming_deadlines}
"""


async def parse_syllabus(text: str) -> dict:
    """Parse syllabus text into structured topics and deadlines."""
    prompt = SYLLABUS_PARSE_PROMPT.format(syllabus_text=text)
    result = await _call_gemini_json(prompt)
    if not isinstance(result, dict) or "topics" not in result or "deadlines" not in result:
        raise ValueError("Gemini response missing required 'topics' and 'deadlines' keys")
    return result


async def generate_study_plan(
    topics: list[dict],
    deadlines: list[dict],
    start_date: str,
    today: str,
) -> list[dict]:
    """Generate a day-by-day study plan from topics and deadlines."""
    prompt = PLAN_GENERATION_PROMPT.format(
        topics_json=json.dumps(topics),
        deadlines_json=json.dumps(deadlines),
        start_date=start_date,
        today=today,
    )
    result = await _call_gemini_json(prompt)
    if not isinstance(result, list):
        raise ValueError("Gemini plan response must be a JSON array")
    for item in result:
        if "date" not in item or "topic_id" not in item:
            raise ValueError(f"Plan item missing required fields: {item}")
    return result


CHAT_SYSTEM_PROMPT = """\
You are StudyOS, a personal study assistant. You help the user manage their study schedule.

Today is {today}.

Current schedule (next 14 days):
{schedule_context}

When the user asks to reschedule, skip, or mark items as complete, respond with a JSON object and nothing else:
{{
  "response": "plain text explanation for the user",
  "actions": [
    {{"type": "reschedule", "study_day_id": "uuid", "new_date": "YYYY-MM-DD"}},
    {{"type": "skip", "study_day_id": "uuid"}},
    {{"type": "mark_complete", "study_day_id": "uuid"}}
  ]
}}

For conversational messages (questions, advice, status updates), respond with plain text only — no JSON.
Never use the JSON format unless the user is explicitly requesting a schedule change.
Be specific — reference actual topic names and dates from the schedule above.
"""


async def chat_with_schedule(
    history: list[dict],
    schedule_context: str,
    today: str,
    user_message: str,
) -> tuple[str, list[dict]]:
    """
    Send a chat message to Gemini with full conversation history and schedule context.

    Returns (response_text, actions) where actions is a list of schedule modifications
    (empty list for plain-text conversational responses).
    """
    client = _get_client()
    system = CHAT_SYSTEM_PROMPT.format(today=today, schedule_context=schedule_context)

    # Gemini uses a chat session; prepend system prompt as first user/model turn
    gemini_history = [
        {"role": "user", "parts": [system]},
        {"role": "model", "parts": ["Understood. I'm ready to help manage the study schedule."]},
    ]
    for msg in history:
        role = "user" if msg["role"] == "user" else "model"
        gemini_history.append({"role": role, "parts": [msg["content"]]})

    chat = client.start_chat(history=gemini_history)
    response = await chat.send_message_async(user_message)
    raw = response.text.strip()

    # Try to parse as structured action response
    try:
        parsed = json.loads(_strip_fences(raw))
        if isinstance(parsed, dict) and "response" in parsed:
            actions = parsed.get("actions", [])
            if not isinstance(actions, list):
                actions = []
            return parsed["response"], actions
    except (json.JSONDecodeError, KeyError):
        pass

    # Plain text conversational response
    return raw, []


async def generate_digest(today_plan: list[dict], upcoming_deadlines: list[dict]) -> str:
    """Generate a plain-text daily digest."""
    prompt = DIGEST_PROMPT.format(
        today_plan=json.dumps(today_plan),
        upcoming_deadlines=json.dumps(upcoming_deadlines),
    )
    client = _get_client()
    response = await client.generate_content_async(prompt)
    return response.text.strip()
