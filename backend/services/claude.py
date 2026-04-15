import json
import os
from typing import Any

import anthropic

from backend.config import settings

CLAUDE_MODEL: str = os.getenv("CLAUDE_MODEL", "claude-sonnet-4-20250514")

_client: anthropic.AsyncAnthropic | None = None


def _get_client() -> anthropic.AsyncAnthropic:
    global _client
    if _client is None:
        _client = anthropic.AsyncAnthropic(api_key=settings.anthropic_api_key)
    return _client


def _strip_fences(text: str) -> str:
    """Strip markdown code fences that Claude sometimes adds around JSON."""
    text = text.strip()
    if text.startswith("```"):
        # Remove opening fence (```json or ```)
        text = text[text.index("\n") + 1:] if "\n" in text else text[3:]
    if text.endswith("```"):
        text = text[: text.rfind("```")]
    return text.strip()


async def _call_claude_json(prompt: str) -> Any:
    """Call Claude and parse the response as JSON. Retries once on parse failure."""
    client = _get_client()
    for attempt in range(2):
        response = await client.messages.create(
            model=CLAUDE_MODEL,
            max_tokens=4096,
            messages=[{"role": "user", "content": prompt}],
        )
        raw = response.content[0].text
        try:
            return json.loads(_strip_fences(raw))
        except json.JSONDecodeError:
            if attempt == 1:
                raise ValueError(
                    f"Claude returned invalid JSON after 2 attempts. Raw: {raw[:200]}"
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
    result = await _call_claude_json(prompt)
    if not isinstance(result, dict) or "topics" not in result or "deadlines" not in result:
        raise ValueError("Claude response missing required 'topics' and 'deadlines' keys")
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
    result = await _call_claude_json(prompt)
    if not isinstance(result, list):
        raise ValueError("Claude plan response must be a JSON array")
    for item in result:
        if "date" not in item or "topic_id" not in item:
            raise ValueError(f"Plan item missing required fields: {item}")
    return result


async def generate_digest(today_plan: list[dict], upcoming_deadlines: list[dict]) -> str:
    """Generate a plain-text daily digest."""
    prompt = DIGEST_PROMPT.format(
        today_plan=json.dumps(today_plan),
        upcoming_deadlines=json.dumps(upcoming_deadlines),
    )
    client = _get_client()
    response = await client.messages.create(
        model=CLAUDE_MODEL,
        max_tokens=512,
        messages=[{"role": "user", "content": prompt}],
    )
    return response.content[0].text.strip()
