const { createCourse, getCourse, listCourses } = require('../db/courses');
const { getPreferences, savePreferences } = require('../db/preferences');
const { getPlan, getFinished, completeConcept } = require('../db/plan');
const { replaceEverything, addCourses, clearEverything } = require('../db/backup');
const { rebuildPlan } = require('../services/planner');
const { writeSettings } = require('../lib/settings');
const { exportData, previewImport, importData } = require('../services/ownData');
const { useTempData } = require('./helpers/tempData');

useTempData();

const TODAY = '2026-12-14'; // a Monday
const LATER = '2027-03-01';
const NOW = new Date('2026-12-14T15:00:00.000Z');
const ALL_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function makeCourse(id, name, conceptNames) {
  return createCourse({
    id,
    name,
    mode: 'ahead',
    createdAt: '2026-12-01T00:00:00.000Z',
    modules: [
      {
        name: `${name} basics`,
        concepts: conceptNames.map((conceptName) => ({ name: conceptName, difficulty: 2 })),
        assessmentDates: [{ type: 'exam', date: '2027-02-10', description: 'Midterm' }, { date: 'TBD' }],
      },
    ],
  });
}

const conceptsOf = (id) => getCourse(id).modules.flatMap((mod) => mod.concepts);
const finishedIds = () => getFinished().map((f) => f.conceptId);

// Two planned courses with one concept finished.
function seed() {
  makeCourse('cs', 'CS 101', ['Arrays', 'Trees', 'Graphs']);
  makeCourse('bio', 'Biology', ['Cells', 'Genes']);
  savePreferences({ availableDays: ALL_DAYS, dailyHours: 2 });
  rebuildPlan(TODAY);
  completeConcept(conceptsOf('cs')[0].id, TODAY);
}

// What another student's (or computer's) export looks like, read back as JSON.
function exportFile() {
  return JSON.parse(JSON.stringify(exportData(NOW)));
}

function add(file, courseIds, rest = {}) {
  return importData({ mode: 'add', file, courseIds, today: TODAY, ...rest });
}

// ── export ───────────────────────────────────────────────────────────────────

describe('exportData', () => {
  it('holds courses, hours, the plan and finished work', () => {
    seed();
    const file = exportFile();

    expect(file.exportedAt).toBe(NOW.toISOString());
    expect(file.preferences).toEqual({ availableDays: ALL_DAYS, dailyHours: 2 });
    const cs = file.courses.find((c) => c.id === 'cs');
    expect(cs).toMatchObject({ name: 'CS 101', mode: 'ahead', confirmedAt: null });
    expect(cs.modules[0].assessments[1]).toEqual({ type: null, date: 'TBD', description: null });
    expect(cs.modules[0].concepts[0].finished).toEqual({
      plannedOn: TODAY,
      position: expect.any(Number),
      finishedOn: TODAY,
    });
    const trees = conceptsOf('cs')[1].id;
    const { date, position } = getPlan().find((entry) => entry.conceptId === trees);
    expect(cs.modules[0].concepts[1].planned).toEqual({ date, position });
  });

  it('never holds AI settings or keys', () => {
    seed();
    writeSettings({ provider: 'openai', providers: { openai: { apiKey: 'sk-secret-123', model: 'm-1' } } });
    expect(JSON.stringify(exportData(NOW))).not.toMatch(/sk-secret-123|openai|m-1|apiKey/);
  });

  it('works with nothing stored, and the file can be restored', () => {
    const file = exportFile();
    expect(file).toMatchObject({ preferences: null, courses: [] });
    expect(importData({ mode: 'replace', file })).toEqual({ courseCount: 0, planned: true });
  });
});

// ── preview ──────────────────────────────────────────────────────────────────

describe('previewImport', () => {
  it('compares the file with the stored courses and changes nothing', () => {
    seed();
    const file = exportFile();
    file.courses[1].id = 'cs-copy';
    const before = exportFile();

    const statuses = previewImport(file).courses.map((c) => [c.id, c.status]);

    expect(statuses).toEqual([['bio', 'already_here'], ['cs-copy', 'same_name']]);
    expect(exportFile()).toEqual(before);
  });
});

// ── replace ──────────────────────────────────────────────────────────────────

describe('importData: replace', () => {
  it('restores an export exactly', () => {
    seed();
    const file = exportFile();
    clearEverything();

    expect(importData({ mode: 'replace', file })).toEqual({ courseCount: 2, planned: true });
    expect(exportFile()).toEqual(file);
  });

  it('removes what was there, including hours the file does not have', () => {
    makeCourse('cs', 'CS 101', ['Arrays']);
    const file = exportFile();
    clearEverything();
    seed();
    makeCourse('art', 'Art', ['Colour']);

    expect(importData({ mode: 'replace', file })).toEqual({ courseCount: 1, planned: false });
    expect(listCourses().map((c) => c.id)).toEqual(['cs']);
    expect(getPreferences()).toBeNull();
    expect(getFinished()).toEqual([]);
    expect(getPlan()).toEqual([]);
  });

  it('changes nothing when the last course is bad', () => {
    seed();
    const before = exportFile();
    const file = exportFile();
    file.courses[1].modules[0].concepts[0].difficulty = 9;

    expect(() => importData({ mode: 'replace', file })).toThrow('CS 101');
    expect(exportFile()).toEqual(before);
  });

  it('rolls back when a write fails part-way', () => {
    seed();
    const before = exportFile();
    const broken = exportData(NOW);
    broken.courses[1].name = null; // not allowed by the database

    expect(() => replaceEverything(broken)).toThrow();
    expect(exportFile()).toEqual(before);
  });
});

// ── add ──────────────────────────────────────────────────────────────────────

describe('importData: add', () => {
  // A file with CS 101 (one concept finished) and Biology, at 2 hours a day.
  let file;

  beforeEach(() => {
    seed();
    file = exportFile();
    clearEverything();
    makeCourse('art', 'Art', ['Colour', 'Light']);
    savePreferences({ availableDays: ['Monday'], dailyHours: 1 });
    rebuildPlan(TODAY);
    completeConcept(conceptsOf('art')[0].id, TODAY);
  });

  it('adds only the chosen courses and keeps the stored course, progress and hours', () => {
    const art = getCourse('art');
    const finished = getFinished();

    expect(add(file, ['cs'])).toEqual({ courseCount: 1, planned: true });

    expect(listCourses().map((c) => c.id)).toEqual(['art', 'cs']);
    expect(getCourse('art')).toEqual(art);
    expect(getCourse('cs').mode).toBe('ahead');
    expect(getFinished()).toEqual(finished);
    expect(getPreferences()).toMatchObject({ availableDays: ['Monday'], dailyHours: 1 });
  });

  it('plans all unfinished work again from today', () => {
    add(file, ['cs'], { today: LATER });

    const unfinished = [conceptsOf('art')[1], ...conceptsOf('cs')].map((c) => c.id);
    expect(getPlan().map((p) => p.conceptId).sort()).toEqual(unfinished.sort());
    expect(getPlan().every((p) => p.date >= LATER)).toBe(true);
  });

  it('brings in finished work only when asked', () => {
    add(file, ['cs'], { includeFinished: true });

    const arrays = conceptsOf('cs')[0].id;
    expect(finishedIds()).toContain(arrays);
    expect(getPlan().map((p) => p.conceptId)).not.toContain(arrays);
  });

  it('saves the course without a plan when no study days are set', () => {
    clearEverything();
    expect(add(file, ['cs'])).toEqual({ courseCount: 1, planned: false });
    expect(listCourses().map((c) => c.id)).toEqual(['cs']);
    expect(getPlan()).toEqual([]);
    expect(getPreferences()).toBeNull();
  });

  it('refuses a course that is already here and leaves it as it was', () => {
    add(file, ['cs']);
    const before = exportFile();
    expect(() => add(file, ['bio', 'cs'])).toThrow('"CS 101" is already here');
    expect(exportFile()).toEqual(before);
  });

  it.each([
    ['no courses', []],
    ['a missing list', undefined],
    ['a course that is not in the file', ['cs', 'nope']],
  ])('refuses %s', (_label, courseIds) => {
    const before = exportFile();
    expect(() => add(file, courseIds)).toThrow(expect.objectContaining({ status: 400 }));
    expect(exportFile()).toEqual(before);
  });

  it('rolls back when a write fails part-way', () => {
    const before = exportFile();
    const broken = { ...file.courses[1], name: null };
    expect(() => addCourses([file.courses[0], broken], { includeFinished: false })).toThrow();
    expect(exportFile()).toEqual(before);
  });
});

it('refuses an unknown import mode', () => {
  const file = exportFile();
  expect(() => importData({ mode: 'merge', file })).toThrow(expect.objectContaining({ status: 400 }));
});
