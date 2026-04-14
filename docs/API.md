# API.md — StudyOS

Load this file when writing or consuming any backend route.

---

## Rules

- All routes prefixed `/api/v1`.
- All routes except `GET /health` require `Authorization: Bearer <supabase_jwt>` header.
- JWT is validated in FastAPI middleware — do not repeat auth logic in individual routers.
- Return Pydantic models from every route. Never return raw dicts.
- Use correct HTTP status codes: `200` OK, `201` Created, `400` Bad request, `401` Unauthorized, `404` Not found, `422` Validation error (FastAPI handles automatically).

---

## Auth

```
POST  /api/v1/auth/session
```
Validates the Supabase JWT, upserts a row in `users`, returns the user object. Called by the frontend on every login.

**Response:**
```json
{ "id": "uuid", "email": "string", "name": "string" }
```

---

## Courses

```
GET    /api/v1/courses
POST   /api/v1/courses
DELETE /api/v1/courses/{id}
```

**POST body:**
```json
{ "name": "CS 1114", "semester": "Fall 2025", "color": "#6366f1" }
```

**GET response:**
```json
[{ "id": "uuid", "name": "string", "semester": "string", "color": "string", "topic_count": 12, "created_at": "iso" }]
```

---

## Syllabus upload + parsing

```
POST  /api/v1/courses/{id}/upload
```
Accepts `multipart/form-data` with a single PDF file field named `file`. Extracts text via pypdf, calls Claude API to parse topics and deadlines, saves results to DB.

**Response:**
```json
{
  "topics": [{ "id": "uuid", "name": "string", "week_number": 3 }],
  "deadlines": [{ "id": "uuid", "title": "string", "due_date": "YYYY-MM-DD", "type": "exam" }]
}
```

**Errors:**
- `400` if PDF is unreadable (scanned/image-based)
- `400` if Claude returns malformed JSON (retry once before failing)

---

## Topics + Deadlines

```
GET  /api/v1/courses/{id}/topics
GET  /api/v1/courses/{id}/deadlines
```

Both return arrays of their respective objects. No pagination needed at this scale.

---

## Study plan

```
GET    /api/v1/plan/today
GET    /api/v1/plan/week
PATCH  /api/v1/plan/{study_day_id}
```

**GET /today response:**
```json
[{
  "id": "uuid",
  "date": "YYYY-MM-DD",
  "completed": false,
  "skipped": false,
  "topic": { "id": "uuid", "name": "Binary trees" },
  "course": { "id": "uuid", "name": "CS 1114", "color": "#6366f1" }
}]
```

**PATCH body** (all fields optional):
```json
{ "completed": true, "skipped": false, "date": "YYYY-MM-DD" }
```
If `date` is changed, this is a reschedule. If `skipped` is set to true, redistribute this topic to the next available day automatically.

---

## Grades

```
GET   /api/v1/grades/{course_id}
POST  /api/v1/grades/{course_id}
GET   /api/v1/grades/{course_id}/summary
```

**POST body:**
```json
{ "assignment": "Homework 1", "score": 88, "max_score": 100, "weight": 0.10, "submitted_at": "YYYY-MM-DD" }
```

**GET /summary response:**
```json
{ "weighted_average": 91.4, "entries": [...] }
```

---

## Digest

```
GET   /api/v1/digest/preview
POST  /api/v1/digest/send
```

**GET /preview response:**
```json
{ "text": "Today you should review Binary Trees for CS 1114 and start your Physics problem set due Friday." }
```

`POST /send` triggers the email via Resend. Also called by a Railway cron job every morning at 8am.

---

## Health check

```
GET  /api/v1/health
```
No auth. Returns `{ "status": "ok" }`. Used by Railway for liveness checks.