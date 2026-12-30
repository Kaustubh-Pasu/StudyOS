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

A personal web application that ingests a course syllabus, extracts every module and concept, weights them by difficulty and proximity to assessments, and generates a daily study plan that tells you exactly *what* to study — not just *that* you should study. Around that plan it covers the rest of the study day: timing the work, notes, recall, homework and grades.

---

## Goals

- Replace vague "I should study tonight" with a specific, prioritized daily task list
- Automatically account for quiz/exam dates when weighting concepts
- Let the user recover from missed days without losing their study strategy
- Support a per-class choice between staying on pace vs. getting ahead
- Be useful every day: to do the work, remember it and see how it is going
- Keep everything except reading course material, the chats and the AI study help working without an AI provider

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
- User can move one unfinished concept to the next day; the next rebuild of the plan places it again

### 6. Your Data
- Settings shows what StudyOS stores and where
- User exports everything except AI settings and API keys to one readable file, including notes, guides, recall cards, study time, to-dos and grades
- User imports a file by adding chosen courses to their own, or by replacing everything
- Adding courses never changes existing courses, finished work or study hours, and leaves out the file's finished work, study time and recall history unless asked
- A file is checked in full before anything changes; an import happens completely or not at all
- User deletes everything after typing a confirmation; there is no undo

### 7. First Look
- User can open a made-up sample semester without a syllabus or an AI provider, and remove it again
- The sample shows the daily features in use: study time, recall, notes, guides, to-dos and grades
- Every screen works on a phone, a tablet and a computer, in a light and a dark theme

### 8. Focus Timer
- User starts a timer on a concept from Today, the schedule, its own page or the command palette
- It counts up, or runs in rounds of 25 or 50 minutes with a break after each and an optional chime
- It survives a reload and works across tabs; time that can't be saved is kept and can be sent again
- Finishing marks the concept complete and saves the time; stopping only saves the time; less than a minute isn't saved

### 9. Topic Page
- Every concept has a page (called a topic on screen) with its place in the plan, the time studied against the time planned, notes and recall cards
- Notes save themselves, and a failed save never loses text
- With an AI provider, the user can ask for a study guide and for suggested cards, and chooses which cards to keep
- Everything written by AI is marked as possibly wrong

### 10. Recall
- Every finished concept comes back the next day to be explained from memory, without the user preparing anything
- User adds question and answer cards to a concept; they come back once it is finished
- User rates each card Again, Hard, Good or Easy, which decides when it returns
- With an AI provider, a typed explanation can be checked against the concept
- Reopening a concept takes its cards out of recall until it is finished again

### 11. To-dos
- User keeps homework and other dated work beside the plan, with an optional day, time and course
- One line such as "essay fri 5pm #bio" is understood without AI, and shows what it understood before it is saved
- To-dos don't use up the plan's study hours

### 12. Progress and Grades
- Shows study time, a 26-week history, time per course, how much is remembered, the recall due in the next week, and concepts missed most
- A streak counts study days; a planned day off doesn't break it, and the same number appears everywhere
- User enters weighted grades and a target per course, and sees what is needed on the rest; scores can be tried without saving
- Grades don't change the study plan

### 13. Staying Close
- A command palette and keyboard shortcuts reach every screen, concept and common action
- Two optional browser reminders a day, one at a chosen time and one in the evening if work is left; they arrive only while StudyOS is open
- A calendar feed for calendar apps on the same computer, and a file for all others
- StudyOS can be installed as an app from the browser

---

## User Flow

1. Add a course → upload syllabus
2. System parses syllabus → extracts modules, concepts, and assessment dates
3. If concepts are unclear → chatbot requests additional material (textbook, notes)
4. User enters setup conversation → provides availability, study hours, and per-course mode
5. System generates daily study schedule
6. User views daily plan → marks concepts complete, and corrects the course if something is wrong
7. If behind or preferences change → reopen chatbot → describe situation → schedule updates

**A normal day, once set up**

1. Open Today → see the day's concepts, to-dos and what is due for recall
2. Start a concept → the focus timer runs → take notes or read the guide on its page
3. Finish it, or move it to the next day
4. Recall what is due → rate each card
5. Now and then, look at Progress → study time, streak, weak concepts, and grades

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
- An export restores the same courses, hours, plan, finished work, notes, recall schedule, study time, to-dos and grades
- A finished concept comes back for recall without any setup by the user
- User can complete the full setup flow (upload → conversation → view plan) in under 5 minutes
