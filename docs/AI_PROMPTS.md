# AI_PROMPTS.md — StudyOS

Load this file when working on syllabus parsing, plan generation, or the daily digest.

---

## Rules

- Model is always `claude-sonnet-4-20250514`. This is defined as `CLAUDE_MODEL` in `backend/services/claude.py`. Never hardcode it anywhere else.
- All prompts instruct Claude to return only valid JSON — no markdown fences, no preamble, no explanation.
- Wrap every Claude API call in a try/except. If the response is not valid JSON, retry once. If it fails again, raise an HTTP 500.
- All Claude logic lives in `backend/services/claude.py`. No other file calls the Anthropic SDK.

---

## 1. Syllabus parsing

**When called:** After pypdf extracts text from an uploaded PDF.

**Input:** Raw syllabus text string.

**Output:** Structured topics and deadlines.

```python
SYLLABUS_PARSE_PROMPT = """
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
```

**Expected output shape:**
```json
{
  "topics": [
    { "name": "Introduction to recursion", "week_number": 3 },
    { "name": "Binary trees", "week_number": 5 }
  ],
  "deadlines": [
    { "title": "Midterm 1", "due_date": "2025-10-01", "type": "exam" },
    { "title": "Homework 2", "due_date": "2025-09-20", "type": "homework" }
  ]
}
```

---

## 2. Study plan generation

**When called:** After syllabus parsing, once topics and deadlines are saved to the DB.

**Input:** List of topics (with week numbers), list of deadlines (with due dates and types), semester start date, today's date.

**Output:** Array of `{ date, topic_id }` pairs covering the full semester.

```python
PLAN_GENERATION_PROMPT = """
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
```

**Expected output shape:**
```json
[
  { "date": "2025-09-01", "topic_id": "abc-123" },
  { "date": "2025-09-02", "topic_id": "def-456" }
]
```

---

## 3. Daily digest

**When called:** Every morning at 8am via cron, and on demand via `GET /api/v1/digest/preview`.

**Input:** Today's study plan (topic + course names), upcoming deadlines within 7 days.

**Output:** 2–4 plain-text sentences. No markdown, no bullet points.

```python
DIGEST_PROMPT = """
You are a friendly academic assistant. Write a short daily study digest for a college student.

Rules:
- 2–4 sentences only. No bullet points. No markdown. No greetings like "Good morning!".
- Be specific — name the actual topics and deadlines.
- If today's plan is empty, say so briefly and mention what's coming up.
- Tone: helpful and direct, not cheerful or motivational.

Today's study plan: {today_plan}
Upcoming deadlines (next 7 days): {upcoming_deadlines}
"""
```

**Example output:**
```
Today, review Binary Trees for CS 1114 and Kinematics for Physics 2305.
You have a Physics quiz on Friday and a CS homework due next Monday — both are close, so prioritize Physics today.
```

---

## Error handling pattern

```python
import anthropic
import json

client = anthropic.Anthropic()
CLAUDE_MODEL = "claude-sonnet-4-20250514"

async def call_claude_json(prompt: str) -> dict:
    for attempt in range(2):
        response = client.messages.create(
            model=CLAUDE_MODEL,
            max_tokens=2048,
            messages=[{ "role": "user", "content": prompt }]
        )
        try:
            return json.loads(response.content[0].text)
        except json.JSONDecodeError:
            if attempt == 1:
                raise ValueError("Claude returned invalid JSON after 2 attempts")
    return {}
```