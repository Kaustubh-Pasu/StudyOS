# StudyOS — Dev Build Flow

Feature-sequenced. Each feature is built backend-first, then wired to the frontend before moving on.

---

## Feature 1: Syllabus Upload & Parsing

### Backend
- Set up Node.js project structure and Express server
- Create a POST `/upload` endpoint that accepts a PDF or raw text body
- Integrate Gemini API — write the system prompt that instructs Gemini to return a strict JSON schema: modules, concepts per module, difficulty score per concept, and assessment dates
- Validate that the response is parseable; if not, retry with a stricter prompt
- Write the parsed output to a local JSON file (`/data/courses/<course_id>.json`)

### Frontend
- Build the course creation screen — course name field and syllabus upload (PDF or paste)
- On upload, hit `/upload` and display the parsed concept list back to the user for review
- Allow the user to rename, remove, or reorder concepts before confirming

---

## Feature 2: Ambiguous Syllabus Handling

### Backend
- After parsing, add a confidence check: if any module has zero concepts extracted, flag it
- Create a POST `/upload/supplement` endpoint that accepts additional material (textbook PDF or pasted text) for a flagged module
- Re-run the Gemini parsing prompt scoped to the flagged module using the supplemental material
- Merge the result back into the course JSON

### Frontend
- If flagged modules exist after initial parse, surface a prompt in the UI: list the flagged modules and ask the user if they have a textbook or outside material
- Provide a second upload flow scoped to the flagged modules
- Re-display the updated concept list after the supplement is processed

---

## Feature 3: Setup Conversation & Preference Storage

### Backend
- Create a POST `/chat` endpoint that maintains conversation state via a message history array passed from the client
- Write the Gemini system prompt for setup mode: the bot knows it needs to collect available days, daily study hours, and per-course study mode (On Pace / Ahead) before it can generate a schedule
- Once all three inputs are collected, return a structured JSON payload alongside the final bot message
- Write collected preferences to `/data/preferences.json`

### Frontend
- Build the chatbot UI component (message thread + input box)
- After the concept list is confirmed, automatically open the chatbot in setup mode
- When the backend signals that setup is complete (structured payload received), show a confirmation summary and a "Generate Schedule" button
- Expose a "Revisit Setup" entry point in the nav that reopens the chatbot in setup mode with existing preferences preloaded

---

## Feature 4: Schedule Generation

### Backend
- Build the scheduling engine as a pure function: inputs are the course JSON (concepts + weights + dates) and preferences JSON (available days, hours, study mode)
- Logic: map weighted concepts onto available days, ensuring concepts with near-term assessment dates are scheduled earlier; respect On Pace vs. Ahead mode per course
- Write the output to `/data/schedule.json` — keyed by date, each entry is an array of concept tasks
- Expose a GET `/schedule` endpoint that returns the full schedule

### Frontend
- Build the daily schedule view — default to today's tasks, with navigation to other days
- Each task shows: concept name, course, difficulty weight
- "Mark Complete" button per task writes completion back to the backend via a PATCH `/schedule/complete` endpoint, which updates `schedule.json`

---

## Feature 5: Chatbot Rescheduler

### Backend
- Extend the `/chat` endpoint to handle post-setup conversations
- The Gemini system prompt for rescheduler mode receives: current `schedule.json`, `courses/*.json`, and `preferences.json` as context
- When the user describes a change (missed days, preference update), Gemini returns an updated schedule JSON
- Backend validates and writes the new schedule to `schedule.json`, replacing the old one
- If the user changes a preference (e.g. new available days), update `preferences.json` as well

### Frontend
- Surface the chatbot as a persistent panel or modal accessible from the schedule view
- After a reschedule, re-fetch `/schedule` and refresh the daily view without a full page reload
- Show a diff summary after rescheduling: which concepts moved and to what dates
