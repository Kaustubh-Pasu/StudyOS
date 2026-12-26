# Business Requirements Document
## StudyOS — Syllabus-Driven Daily Study Planner

**Version:** 1.0  
**Author:** Kaustubh  
**Status:** Draft

---

## Problem

College coursework doesn't tell you what to study each day — just what's due and when. Keeping pace with a class is easy; getting ahead of it isn't. With multiple courses running simultaneously, there's no clear signal for how to allocate daily study time across concepts, and falling behind in one class can cascade quickly.

---

## Solution

A personal web application that ingests a course syllabus, extracts every module and concept, weights them by difficulty and proximity to assessments, and generates a daily study plan that tells you exactly *what* to study — not just *that* you should study.

---

## Goals

- Replace vague "I should study tonight" with a specific, prioritized daily task list
- Automatically account for quiz/exam dates when weighting concepts
- Let the user recover from missed days without losing their study strategy
- Support a per-class choice between staying on pace vs. getting ahead

---

## Core Features

### 1. Syllabus Upload & Parsing
- User uploads a PDF, adds photos or screenshots, or pastes syllabus text per course
- iPhone photos (HEIC) are converted automatically, and a model that can't read images is refused instead of trusted
- The chosen AI model parses the syllabus and returns structured JSON: modules, concepts per module, quiz/exam dates, and due dates
- If the syllabus lacks clearly defined concepts (e.g. only lists textbook chapters), the editor names the modules without concepts, and the user adds the relevant textbook or other material there
- User can add more files to a course at any time (PDF, photos or pasted text); a file only suggests concepts, modules and dates, the user chooses which to add, and their own dates stay selected when the file disagrees
- User reviews what was found, and can reopen the same editor at any time to correct names, dates, modules and concepts
- Saving an edit updates the plan; renaming or moving a concept keeps its progress, and finished work is deleted only after the user confirms it

### 2. Concept Weighting
- After parsing, the model is prompted to return a structured JSON object assigning each concept a difficulty score and an assessment proximity score
- Output is deterministically parseable — no freeform text in the weight response
- User can override each concept's difficulty in the course editor

### 3. Setup Conversation & Schedule Generation
- After syllabus upload, the user enters a one-time setup conversation with the chatbot
- The chatbot collects: daily study time available, days of the week available, and per-course study mode (On Pace vs. Ahead)
- These preferences are stored locally in the app's SQLite database
- The system uses the collected preferences and concept weights to generate a daily study schedule
- Setup can be revisited at any time through the same chatbot interface

### 4. Chatbot
- Single chatbot interface powered by the chosen AI model, used for both setup and ongoing schedule management
- During setup: collects availability and preferences, then triggers schedule generation
- After setup: user can report missed days or request changes; chatbot regenerates the schedule accordingly
- Bot prioritizes concepts near upcoming assessments when compressing a missed period

### 5. Daily Schedule View
- Outputs a daily task list per course: what concept to study, from which course
- Per-course toggle: **On Pace** (match class schedule) vs. **Ahead** (aim to finish each module 7 days before its assessment, since StudyOS knows assessment dates but not class dates)
- User marks concepts complete, or takes that back; progress is stored locally, separately from the plan, so rescheduling never erases it

### 6. Your Data
- Settings shows what StudyOS stores and where
- User exports everything except AI settings and API keys to one readable file
- User imports a file by adding chosen courses to their own, or by replacing everything
- Adding courses never changes existing courses, finished work or study hours, and leaves out the file's finished work unless asked
- A file is checked in full before anything changes; an import happens completely or not at all
- User deletes everything after typing a confirmation; there is no undo

### 7. First Look
- User can open a made-up sample semester without a syllabus or an AI provider, and remove it again
- Every screen works on a phone, a tablet and a computer, in a light and a dark theme

---

## User Flow

1. Add a course → upload syllabus
2. System parses syllabus → extracts modules, concepts, and assessment dates
3. If concepts are unclear → chatbot requests additional material (textbook, notes)
4. User enters setup conversation → provides availability, study hours, and per-course mode
5. System generates daily study schedule
6. User views daily plan → marks concepts complete, and corrects the course if something is wrong
7. If behind or preferences change → reopen chatbot → describe situation → schedule updates

---

## Tech Stack

| Layer | Choice |
|---|---|
| Frontend | React |
| Backend | Node.js |
| LLM | User's choice: Gemini, OpenAI, Anthropic, Mistral, Ollama, LM Studio or OpenAI-compatible |
| Storage | Local SQLite database |
| Auth | None (personal tool) |

---

## Success Criteria

- Syllabus upload produces a complete, structured concept list that can be parsed without post-processing
- Daily schedule reflects correct assessment proximity weighting
- Chatbot successfully reschedules a missed period without dropping concepts before the next exam
- An export restores the same courses, hours, plan and finished work
- User can complete the full setup flow (upload → conversation → view plan) in under 5 minutes
