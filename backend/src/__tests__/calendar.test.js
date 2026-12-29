const request = require('supertest');
const express = require('express');
const calendarRouter = require('../routes/calendar');
const { getDb } = require('../db');
const { createCourse } = require('../db/courses');
const { replacePlan, completeConcept } = require('../db/plan');
const { escapeText, foldLine, buildIcsCalendar } = require('../services/icsFile');
const { useTempData } = require('./helpers/tempData');

useTempData();

const app = express();
app.use('/calendar', calendarRouter);

function unfoldIcs(text) {
  return text.replace(/\r\n[ \t]/g, '');
}

function splitEvents(icsText) {
  const unfolded = unfoldIcs(icsText);
  const matches = unfolded.match(/BEGIN:VEVENT\r\n[\s\S]*?END:VEVENT/g);
  return matches ?? [];
}

function addSampleCourse() {
  return createCourse({
    id: 'cs101',
    name: 'CS 101, Intro',
    modules: [
      {
        name: 'Arrays; Basics',
        concepts: [
          { id: 'c1', name: 'Dynamic arrays', difficulty: 2 },
          { id: 'c2', name: 'Hash tables', difficulty: 3 },
        ],
        assessmentDates: [
          { type: 'midterm', date: '2026-07-15', description: 'Midterm exam' },
          { type: 'quiz', date: 'TBD', description: 'Pop quiz' },
        ],
      },
      {
        name: 'Trees',
        concepts: [{ id: 'c3', name: 'Binary trees', difficulty: 4 }],
        assessmentDates: [
          // Same assessment covering two modules: must appear once in the feed.
          { type: 'midterm', date: '2026-07-15', description: 'Midterm exam' },
          { type: 'final', date: '2026-08-01', description: '' },
        ],
      },
    ],
  });
}

function insertTodo({ id, courseId = null, title, dueOn = null, dueTime = null, doneOn = null }) {
  getDb()
    .prepare(
      `INSERT INTO todos (id, course_id, title, due_on, due_time, done_on, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(id, courseId, title, dueOn, dueTime, doneOn, '2026-07-01T10:00:00.000Z');
}

describe('icsFile helpers', () => {
  it('escapes backslashes, semicolons, commas and newlines in RFC 5545 order', () => {
    expect(escapeText('A\\B; C, D\r\nE\nF')).toBe('A\\\\B\\; C\\, D\\nE\\nF');
  });

  it('folds lines at 75 octets without splitting multi-byte UTF-8 characters', () => {
    const prefix = 'SUMMARY:';
    // Each emoji/accented char here is 4 bytes (😀) or 2 bytes (é); test 4-byte UTF-8 boundary.
    const repeat4Byte = '😀'.repeat(30); // 120 bytes
    const folded = foldLine(prefix + repeat4Byte);
    const segments = folded.split('\r\n');
    expect(segments.length).toBeGreaterThan(1);
    for (const seg of segments) {
      expect(Buffer.byteLength(seg, 'utf8')).toBeLessThanOrEqual(75);
      // Re-encoding and decoding must never produce replacement characters (U+FFFD).
      expect(Buffer.from(seg, 'utf8').toString('utf8')).toBe(seg);
    }
    expect(segments[1].startsWith(' ')).toBe(true);
    expect(unfoldIcs(folded)).toBe(prefix + repeat4Byte);
  });

  it('emits CRLF, calendar name, refresh interval, DTSTAMP and stable UIDs', () => {
    const now = new Date('2026-07-05T12:34:56.000Z');
    const ics = buildIcsCalendar({
      planEntries: [
        { date: '2026-07-06', conceptId: 'c1', conceptName: 'Arrays', difficulty: 2, courseId: 'cs101', courseName: 'CS 101', completed: false },
      ],
      now,
    });
    expect(ics.endsWith('\r\n')).toBe(true);
    // No bare LF outside CRLF.
    expect(ics.replace(/\r\n/g, '')).not.toContain('\n');
    expect(ics).toContain('NAME:StudyOS\r\n');
    expect(ics).toContain('X-WR-CALNAME:StudyOS\r\n');
    expect(ics).toContain('REFRESH-INTERVAL;VALUE=DURATION:PT1H\r\n');
    expect(ics).toContain('X-PUBLISHED-TTL:PT1H\r\n');
    expect(ics).toContain('DTSTAMP:20260705T123456Z\r\n');
    expect(ics).toContain('UID:plan-2026-07-06@studyos.local\r\n');
  });
});

describe('GET /calendar/studyos.ics', () => {
  it('returns an empty valid calendar when no data exists', async () => {
    const res = await request(app).get('/calendar/studyos.ics');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/calendar/);
    expect(res.text).toContain('BEGIN:VCALENDAR\r\n');
    expect(res.text).toContain('END:VCALENDAR\r\n');
    expect(splitEvents(res.text)).toHaveLength(0);
  });

  it('includes plan days, deduplicated multi-module exams, and dated todos by default', async () => {
    const course = addSampleCourse();
    const concepts = course.modules.flatMap((m) => m.concepts);
    replacePlan([
      { conceptId: concepts[0].id, date: '2026-07-06', position: 0 },
      { conceptId: concepts[1].id, date: '2026-07-06', position: 1 },
      { conceptId: concepts[2].id, date: '2026-07-07', position: 0 },
    ]);
    completeConcept(concepts[0].id, '2026-07-06');

    insertTodo({ id: 't-timed', courseId: course.id, title: 'Submit lab, part 1', dueOn: '2026-07-08', dueTime: '23:45' });
    insertTodo({ id: 't-allday', title: 'Buy notebook', dueOn: '2026-07-09' });
    insertTodo({ id: 't-undated', title: 'Organize desk' });
    insertTodo({ id: 't-done', title: 'Already done', dueOn: '2026-07-08', doneOn: '2026-07-07' });

    const res = await request(app).get('/calendar/studyos.ics');
    expect(res.status).toBe(200);
    const events = splitEvents(res.text);

    // 2 plan days + 2 real-date exams (midterm grouped once, final) + 2 open dated todos = 6
    expect(events).toHaveLength(6);

    const planDay1 = events.find((e) => e.includes('UID:plan-2026-07-06@studyos.local'));
    expect(planDay1).toContain('DTSTART;VALUE=DATE:20260706');
    expect(planDay1).toContain('DTEND;VALUE=DATE:20260707');
    expect(planDay1).toContain('SUMMARY:Study plan: 2 topics');
    expect(planDay1).toContain('[Done] CS 101\\, Intro: Dynamic arrays (60 min)');
    expect(planDay1).toContain('CS 101\\, Intro: Hash tables (90 min)');

    // Multi-module midterm appears once with both modules in description; TBD quiz skipped.
    const midterms = events.filter((e) => e.includes('Midterm exam'));
    expect(midterms).toHaveLength(1);
    expect(midterms[0]).toContain('DTSTART;VALUE=DATE:20260715');
    expect(midterms[0]).toContain('DTEND;VALUE=DATE:20260716');
    expect(midterms[0]).toContain('Modules: Arrays\\; Basics\\, Trees');

    // Timed to-do uses floating local time (no Z) and handles midnight rollover.
    const timedTodo = events.find((e) => e.includes('UID:todo-t-timed@studyos.local'));
    expect(timedTodo).toContain('DTSTART:20260708T234500\r\n');
    expect(timedTodo).toContain('DTEND:20260709T001500\r\n');
    expect(timedTodo).toContain('SUMMARY:Submit lab\\, part 1');

    // Untimed dated to-do is all-day.
    const allDayTodo = events.find((e) => e.includes('UID:todo-t-allday@studyos.local'));
    expect(allDayTodo).toContain('DTSTART;VALUE=DATE:20260709');
    expect(allDayTodo).toContain('DTEND;VALUE=DATE:20260710');

    // Undated or completed to-dos are excluded.
    expect(res.text).not.toContain('Organize desk');
    expect(res.text).not.toContain('Already done');
  });

  it('filters sections with ?include= and returns stable UIDs across requests', async () => {
    const course = addSampleCourse();
    const concepts = course.modules.flatMap((m) => m.concepts);
    replacePlan([{ conceptId: concepts[0].id, date: '2026-07-06', position: 0 }]);
    insertTodo({ id: 't1', title: 'Read chapter 1', dueOn: '2026-07-07', dueTime: '17:00' });

    const onlyExams = await request(app).get('/calendar/studyos.ics?include=exams');
    expect(onlyExams.status).toBe(200);
    expect(splitEvents(onlyExams.text)).toHaveLength(2);
    expect(onlyExams.text).not.toContain('plan-2026-07-06');
    expect(onlyExams.text).not.toContain('todo-t1');

    const secondExams = await request(app).get('/calendar/studyos.ics?include=exams');
    const uids1 = splitEvents(onlyExams.text).map((e) => /UID:([^\r\n]+)/.exec(e)[1]);
    const uids2 = splitEvents(secondExams.text).map((e) => /UID:([^\r\n]+)/.exec(e)[1]);
    expect(uids1).toEqual(uids2);

    const empty = await request(app).get('/calendar/studyos.ics?include=');
    expect(empty.status).toBe(200);
    expect(splitEvents(empty.text)).toHaveLength(0);
  });

  it('sets attachment disposition when download=1 is requested', async () => {
    const res = await request(app).get('/calendar/studyos.ics?download=1');
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toBe('attachment; filename="studyos.ics"');
  });

  it('returns 400 for invalid include values', async () => {
    const res = await request(app).get('/calendar/studyos.ics?include=plan,unknown');
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('include may only contain plan, exams and todos.');
  });
});
