# Schedule Bot — Design Spec

**Date:** 2026-04-14  
**Status:** Approved  
**Feature:** In-app chat widget for natural language study schedule adjustments

---

## Overview

A floating in-app chat widget that lets users adjust their study schedule using plain language. The bot parses the request, shows a preview of what will change, and only applies changes after the user confirms.

Chat history is held in React state for the duration of the session — it gives Claude conversational context within a chat (so follow-ups like "actually skip Wednesday too" work) but is discarded when the widget closes. Nothing is persisted to the database.

---

## Supported Adjustment Types

| Type | Example user message |
|---|---|
| Skip specific days | "I can't study Thursday and Friday" |
| Block a date range | "I'm traveling next week, move everything" |
| Swap topic order | "Move Binary Trees to later, I'm not ready for it" |

---

## Architecture

### New files

| File | Purpose |
|---|---|
| `backend/routers/bot.py` | Two new endpoints: `/bot/preview` and `/bot/apply` |
| `frontend/components/schedule-bot.tsx` | Floating chat widget component |

### Modified files

| File | Change |
|---|---|
| `backend/services/claude.py` | Add `BOT_SCHEDULE_PROMPT` and `parse_schedule_adjustment()` |
| `backend/main.py` | Register `bot` router |
| `frontend/app/dashboard/page.tsx` | Mount `<ScheduleBot />` |
| `frontend/lib/api.ts` | Add `botPreview()` and `botApply()` typed fetch functions |

---

## API

### `POST /api/v1/bot/preview`

Parses the user's message and returns a proposed schedule change. **No DB writes.**

**Request:**
```json
{
  "messages": [
    { "role": "user", "content": "I can't study Thursday or Friday" },
    { "role": "bot", "content": "Got it — here's what would change..." }
  ],
  "current_plan": [
    { "id": "uuid", "date": "YYYY-MM-DD", "topic": { "name": "Binary Trees" }, "course": { "name": "CS 1114" } }
  ]
}
```

**Response:**
```json
{
  "intent": "skip_days",
  "preview_text": "4 study sessions on Thursday and Friday will be redistributed to the following week.",
  "changes": [
    { "study_day_id": "uuid", "action": "reschedule", "new_date": "YYYY-MM-DD" }
  ],
  "clarification_needed": null
}
```

- If `clarification_needed` is non-null, `changes` will be empty. The frontend renders the clarification as a bot reply and skips the confirmation step.
- `intent` is one of: `"skip_days"` | `"block_range"` | `"swap_topic"` | `"unclear"`

---

### `POST /api/v1/bot/apply`

Applies a previously previewed change. Calls the existing `PATCH /plan/{study_day_id}` logic for each change in the array.

**Request:**
```json
{
  "changes": [
    { "study_day_id": "uuid", "action": "reschedule", "new_date": "YYYY-MM-DD" },
    { "study_day_id": "uuid", "action": "skip", "new_date": null }
  ]
}
```

**Response:**
```json
{ "updated": 4 }
```

---

## Claude Prompt

Lives in `backend/services/claude.py` as `BOT_SCHEDULE_PROMPT`. Called by a new `parse_schedule_adjustment()` function.

```python
BOT_SCHEDULE_PROMPT = """
You are a study schedule assistant. The user wants to adjust their study plan.
Analyze their message and return a proposed schedule change as JSON.

Conversation history:
{history}

Current study plan (next 30 days):
{current_plan}

Return ONLY valid JSON — no markdown, no explanation:
{{
  "intent": "skip_days" | "block_range" | "swap_topic" | "unclear",
  "preview_text": "string — one sentence explaining what will change",
  "changes": [
    {{
      "study_day_id": "uuid",
      "action": "skip" | "reschedule",
      "new_date": "YYYY-MM-DD or null if skip"
    }}
  ],
  "clarification_needed": "string or null — ask the user if intent is unclear"
}}

Rules:
- If intent is unclear, set clarification_needed and return empty changes[].
- For block_range, redistribute affected topics to the next available days after the range.
- For swap_topic, swap the dates of the two affected study_day rows.
- Never schedule on Sundays.
- Never schedule in the past.
"""
```

Error handling follows the existing pattern in `claude.py`: retry once on invalid JSON, raise HTTP 500 on second failure.

---

## Frontend Widget

**Component:** `frontend/components/schedule-bot.tsx`  
**Mounted in:** `frontend/app/dashboard/page.tsx`

### State
```ts
type Message = {
  role: "user" | "bot"
  content: string
  preview?: {
    preview_text: string
    changes: ScheduleChange[]
  }
}

const [messages, setMessages] = useState<Message[]>([])
const [isOpen, setIsOpen] = useState(false)
const [isLoading, setIsLoading] = useState(false)
```

### UI structure
- Floating button, fixed bottom-right corner, opens/closes the panel
- Panel: scrollable message thread + text input + send button
- When a preview is returned: inline confirmation card beneath the bot message
  - Shows `preview_text`
  - "Confirm" button → calls `botApply()` → shows success message → re-fetches plan
  - "Cancel" button → dismisses card, appends "Okay, no changes made." as bot reply
- When `clarification_needed` is non-null: renders as a plain bot reply, no confirmation card

### History & memory
- `messages[]` accumulates for the life of the open widget
- Full history is sent with every `/bot/preview` request so Claude has context
- `setMessages([])` is called `onClose` — no DB write, no persistence

### API calls
Both calls go through `frontend/lib/api.ts` per project convention. No raw `fetch()` in the component.

```ts
// frontend/lib/api.ts additions
export async function botPreview(messages: Message[], currentPlan: StudyDay[]): Promise<BotPreviewResponse>
export async function botApply(changes: ScheduleChange[]): Promise<{ updated: number }>
```

---

## Data Flow (end-to-end)

```
User types message
  → append to messages[] (role: "user")
  → setIsLoading(true)
  → POST /api/v1/bot/preview { messages, current_plan }
      → claude.py: format history + plan, call Claude
      → parse JSON response
      → return { intent, preview_text, changes, clarification_needed }
  → setIsLoading(false)

  if clarification_needed:
    → append bot message with clarification text
    → wait for next user message

  if changes present:
    → append bot message with preview card
    → user clicks Confirm
      → POST /api/v1/bot/apply { changes }
          → for each change: call existing PATCH /plan/{id} logic
          → return { updated: N }
      → append bot message "Done — N sessions updated."
      → trigger plan re-fetch in dashboard

  if user clicks Cancel:
    → append bot message "Okay, no changes made."
```

---

## Error Handling

| Scenario | Behavior |
|---|---|
| Claude returns invalid JSON (after retry) | Bot replies: "Something went wrong — please try again." |
| `new_date` lands on a Sunday | Claude prompt forbids this; backend validates and rejects with 400 if it slips through |
| `new_date` is in the past | Same — prompt forbids, backend validates |
| `study_day_id` not found | `/bot/apply` returns 404 for that entry, frontend shows partial success message |
| Network error | Frontend catches and appends error message to chat |

---

## What This Does Not Do

- No SMS, WhatsApp, or external messaging channel — in-app only
- No persistent chat history — session only
- No proactive suggestions — bot only responds to user messages
- No grade adjustments — schedule changes only
