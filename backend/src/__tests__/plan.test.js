const os = require('os');
const fs = require('fs');
const path = require('path');

const { getDb, closeDb } = require('../db');
const { createCourse, updateModules, deleteCourse } = require('../db/courses');
const {
  getPlan,
  replacePlan,
  getFinished,
  completeConcept,
  reopenConcept,
  getSchedule,
} = require('../db/plan');

let tmpDir;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyos-plan-test-'));
  process.env.DATA_DIR = tmpDir;
});

afterEach(() => {
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

// ── helpers ──────────────────────────────────────────────────────────────────

function makeCourse(overrides = {}) {
  return createCourse({
    id: 'bio-1',
    name: 'Biology',
    createdAt: '2026-01-05T10:00:00.000Z',
    modules: [
      {
        name: 'Cells',
        concepts: [
          { name: 'Membranes', difficulty: 2 },
          { name: 'Organelles', difficulty: 4 },
        ],
      },
      { name: 'Genetics', concepts: [{ name: 'DNA', difficulty: 3 }] },
    ],
    ...overrides,
  });
}

function conceptIds(course) {
  return course.modules.flatMap((m) => m.concepts.map((c) => c.id));
}

function count(table) {
  return getDb().prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
}

// ── tests ────────────────────────────────────────────────────────────────────

describe('replacePlan and getPlan', () => {
  test('stores entries and returns them as plain objects', () => {
    const [a, b] = conceptIds(makeCourse());
    replacePlan([
      { conceptId: a, date: '2026-02-01', position: 0 },
      { conceptId: b, date: '2026-02-01', position: 1 },
    ]);

    const plan = getPlan();
    expect(plan).toEqual([
      { conceptId: a, date: '2026-02-01', position: 0 },
      { conceptId: b, date: '2026-02-01', position: 1 },
    ]);
    expect(Object.getPrototypeOf(plan[0])).toBe(Object.prototype);
  });

  test('replaces the previous entries', () => {
    const [a, b, c] = conceptIds(makeCourse());
    replacePlan([{ conceptId: a, date: '2026-02-01', position: 0 }]);
    replacePlan([
      { conceptId: b, date: '2026-02-02', position: 0 },
      { conceptId: c, date: '2026-02-03', position: 0 },
    ]);
    expect(getPlan().map((e) => e.conceptId)).toEqual([b, c]);
  });

  test('leaves the old plan in place when replacing fails', () => {
    const [a, b] = conceptIds(makeCourse());
    replacePlan([{ conceptId: a, date: '2026-02-01', position: 0 }]);
    const before = getPlan();

    expect(() =>
      replacePlan([
        { conceptId: b, date: '2026-02-02', position: 0 },
        { conceptId: 'no-such-concept', date: '2026-02-02', position: 1 },
      ])
    ).toThrow();
    expect(getPlan()).toEqual(before);
  });
});

describe('reopenConcept', () => {
  test('puts finished work back where it was planned', () => {
    const [a, b] = conceptIds(makeCourse());
    const plan = [
      { conceptId: a, date: '2026-02-01', position: 0 },
      { conceptId: b, date: '2026-02-01', position: 1 },
    ];
    replacePlan(plan);
    completeConcept(a, '2026-02-03');

    expect(reopenConcept(a)).toBe(true);

    expect(getPlan()).toEqual(plan);
    expect(getFinished()).toEqual([]);
  });

  test('changes nothing for work that is still planned', () => {
    const [a] = conceptIds(makeCourse());
    const plan = [{ conceptId: a, date: '2026-02-01', position: 0 }];
    replacePlan(plan);
    expect(reopenConcept(a)).toBe(true);
    expect(getPlan()).toEqual(plan);
  });

  test('returns false for an unknown concept', () => {
    expect(reopenConcept('nope')).toBe(false);
  });
});

describe('completeConcept', () => {
  test('moves a planned concept into finished work', () => {
    const [a, b] = conceptIds(makeCourse());
    replacePlan([
      { conceptId: a, date: '2026-02-01', position: 0 },
      { conceptId: b, date: '2026-02-02', position: 0 },
    ]);

    expect(completeConcept(a, '2026-02-03')).toBe(true);
    expect(getPlan().map((e) => e.conceptId)).toEqual([b]);
    expect(getFinished()).toEqual([{ conceptId: a, difficulty: 2, finishedOn: '2026-02-03' }]);
  });

  test('finishing twice succeeds and stores one completion', () => {
    const [a] = conceptIds(makeCourse());
    replacePlan([{ conceptId: a, date: '2026-02-01', position: 0 }]);

    expect(completeConcept(a, '2026-02-03')).toBe(true);
    expect(completeConcept(a, '2026-02-09')).toBe(true);

    expect(count('completions')).toBe(1);
    expect(getFinished()[0].finishedOn).toBe('2026-02-03');
  });

  test('returns false for an unknown concept', () => {
    makeCourse();
    expect(completeConcept('nope', '2026-02-03')).toBe(false);
    expect(count('completions')).toBe(0);
  });

  test('returns false for a concept that is neither planned nor finished', () => {
    const [a] = conceptIds(makeCourse());
    expect(completeConcept(a, '2026-02-03')).toBe(false);
    expect(count('completions')).toBe(0);
  });
});

describe('getSchedule', () => {
  test('returns null when nothing is planned or finished', () => {
    makeCourse();
    expect(getSchedule()).toBeNull();
  });

  test('groups tasks by date, sorted by date and then position', () => {
    const [membranes, organelles, dna] = conceptIds(makeCourse());
    replacePlan([
      { conceptId: dna, date: '2026-02-02', position: 0 },
      { conceptId: organelles, date: '2026-02-01', position: 1 },
      { conceptId: membranes, date: '2026-02-01', position: 0 },
    ]);

    const schedule = getSchedule();
    expect(Object.keys(schedule)).toEqual(['2026-02-01', '2026-02-02']);
    expect(schedule['2026-02-01']).toEqual([
      {
        id: membranes,
        conceptName: 'Membranes',
        courseName: 'Biology',
        courseId: 'bio-1',
        difficulty: 2,
        completed: false,
      },
      {
        id: organelles,
        conceptName: 'Organelles',
        courseName: 'Biology',
        courseId: 'bio-1',
        difficulty: 4,
        completed: false,
      },
    ]);
    expect(schedule['2026-02-02'].map((t) => t.conceptName)).toEqual(['DNA']);
  });

  test('shows finished tasks on their planned date among planned ones', () => {
    const [membranes, organelles] = conceptIds(makeCourse());
    replacePlan([
      { conceptId: membranes, date: '2026-02-01', position: 0 },
      { conceptId: organelles, date: '2026-02-01', position: 1 },
    ]);
    completeConcept(membranes, '2026-02-05');

    const day = getSchedule()['2026-02-01'];
    expect(day.map((t) => [t.conceptName, t.completed])).toEqual([
      ['Membranes', true],
      ['Organelles', false],
    ]);
  });

  test('orders a planned and a finished task at the same position deterministically', () => {
    const ids = conceptIds(makeCourse());
    replacePlan(ids.map((conceptId) => ({ conceptId, date: '2026-02-01', position: 0 })));
    completeConcept(ids[1], '2026-02-01');

    const order = getSchedule()['2026-02-01'].map((t) => t.id);
    expect(order).toEqual([...ids].sort());
  });

  test('keeps finished work through two plan replacements', () => {
    const [a, b, c] = conceptIds(makeCourse());
    replacePlan([
      { conceptId: a, date: '2026-02-01', position: 0 },
      { conceptId: b, date: '2026-02-02', position: 0 },
    ]);
    completeConcept(a, '2026-02-01');

    replacePlan([{ conceptId: b, date: '2026-02-04', position: 0 }]);
    replacePlan([{ conceptId: c, date: '2026-02-05', position: 0 }]);

    const schedule = getSchedule();
    expect(schedule['2026-02-01']).toHaveLength(1);
    expect(schedule['2026-02-01'][0]).toMatchObject({ id: a, completed: true });
    expect(schedule['2026-02-05'][0]).toMatchObject({ id: c, completed: false });
    expect(getFinished().map((f) => f.conceptId)).toEqual([a]);
  });

  test('shows only finished work when the plan is empty', () => {
    const [a] = conceptIds(makeCourse());
    replacePlan([{ conceptId: a, date: '2026-02-01', position: 0 }]);
    completeConcept(a, '2026-02-01');
    replacePlan([]);

    expect(Object.keys(getSchedule())).toEqual(['2026-02-01']);
  });
});

describe('progress and course edits', () => {
  test('keeps progress when a concept is renamed, reordered or moved to another module', () => {
    const original = makeCourse();
    const [cells, genetics] = original.modules;
    const [membranes, organelles] = cells.concepts;
    replacePlan([
      { conceptId: membranes.id, date: '2026-02-01', position: 0 },
      { conceptId: organelles.id, date: '2026-02-01', position: 1 },
    ]);
    completeConcept(membranes.id, '2026-02-02');

    // Rename.
    updateModules('bio-1', [
      { ...cells, concepts: [{ ...membranes, name: 'Cell membranes' }, organelles] },
      genetics,
    ]);
    let task = getSchedule()['2026-02-01'][0];
    expect(task).toMatchObject({ id: membranes.id, conceptName: 'Cell membranes', completed: true });

    // Reorder within the module.
    updateModules('bio-1', [{ ...cells, concepts: [organelles, membranes] }, genetics]);
    task = getSchedule()['2026-02-01'][0];
    expect(task).toMatchObject({ id: membranes.id, completed: true });

    // Move to another module.
    updateModules('bio-1', [
      { ...cells, concepts: [organelles] },
      { ...genetics, concepts: [...genetics.concepts, membranes] },
    ]);
    task = getSchedule()['2026-02-01'][0];
    expect(task).toMatchObject({ id: membranes.id, completed: true });
    expect(getFinished().map((f) => f.conceptId)).toEqual([membranes.id]);
    expect(getPlan().map((e) => e.conceptId)).toEqual([organelles.id]);
  });

  test('removes progress when its concept or course is deleted', () => {
    const original = makeCourse();
    const other = makeCourse({
      id: 'chem-1',
      name: 'Chemistry',
      modules: [{ name: 'Atoms', concepts: [{ name: 'Electrons', difficulty: 3 }] }],
    });
    const [membranes, organelles] = original.modules[0].concepts;
    const [electrons] = conceptIds(other);
    replacePlan([
      { conceptId: membranes.id, date: '2026-02-01', position: 0 },
      { conceptId: organelles.id, date: '2026-02-01', position: 1 },
      { conceptId: electrons, date: '2026-02-02', position: 0 },
    ]);
    completeConcept(membranes.id, '2026-02-02');
    completeConcept(electrons, '2026-02-02');

    // Dropping a concept removes its completion and plan row.
    updateModules('bio-1', [{ ...original.modules[0], concepts: [] }, original.modules[1]]);
    expect(count('completions')).toBe(1);
    expect(getPlan()).toEqual([]);

    // Deleting a course removes the rest of its progress.
    expect(deleteCourse('chem-1')).toBe(true);
    expect(count('completions')).toBe(0);
    expect(getSchedule()).toBeNull();
  });
});
