const os = require('os');
const fs = require('fs');
const path = require('path');

const { getDb, closeDb, transaction } = require('../db');
const {
  createCourse,
  addCourseFiles,
  listCourses,
  getCourse,
  updateModules,
  deleteCourse,
} = require('../db/courses');
const { getPreferences, savePreferences } = require('../db/preferences');

let tmpDir;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyos-db-test-'));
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
        assessmentDates: [{ type: 'quiz', date: '2026-02-01', description: 'Quiz 1' }],
      },
      { name: 'Genetics', concepts: [{ name: 'DNA', difficulty: 3 }], assessmentDates: [] },
    ],
    ...overrides,
  });
}

function count(table) {
  return getDb().prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
}

function conceptNames(course) {
  return course.modules.map((m) => m.concepts.map((c) => c.name));
}

// ── database ─────────────────────────────────────────────────────────────────

describe('getDb', () => {
  test('creates the schema at version 2 and keeps data across reopening', () => {
    expect(getDb().prepare('PRAGMA user_version').get().user_version).toBe(2);
    makeCourse();
    closeDb();

    expect(getDb().prepare('PRAGMA user_version').get().user_version).toBe(2);
    expect(getCourse('bio-1').name).toBe('Biology');
  });

  test('creates the data folder when it does not exist', () => {
    process.env.DATA_DIR = path.join(tmpDir, 'nested', 'data');
    getDb();
    expect(fs.existsSync(path.join(process.env.DATA_DIR, 'studyos.db'))).toBe(true);
  });

  test('refuses a database from a newer version', () => {
    getDb().exec('PRAGMA user_version = 99');
    closeDb();
    expect(() => getDb()).toThrow(/newer version of StudyOS/);
    // The failed open must not leave a half-set-up connection behind.
    expect(() => getDb()).toThrow(/newer version of StudyOS/);
  });

  test('enforces foreign keys', () => {
    expect(() =>
      getDb()
        .prepare("INSERT INTO modules (id, course_id, position, name) VALUES ('m', 'missing', 0, 'x')")
        .run()
    ).toThrow(/FOREIGN KEY/);
  });
});

describe('transaction', () => {
  test('rolls back a failed transaction', () => {
    expect(() =>
      transaction(() => {
        makeCourse();
        throw new Error('boom');
      })
    ).toThrow('boom');
    expect(listCourses()).toEqual([]);
  });

  test('returns the callback result and commits', () => {
    expect(transaction(() => makeCourse().id)).toBe('bio-1');
    expect(getCourse('bio-1')).not.toBeNull();
  });

  test('runs nested calls inside the outer transaction', () => {
    expect(() =>
      transaction(() => {
        transaction(() => makeCourse());
        throw new Error('outer fails');
      })
    ).toThrow('outer fails');
    expect(listCourses()).toEqual([]);
  });
});

// ── courses ──────────────────────────────────────────────────────────────────

describe('createCourse', () => {
  test('gives every module and concept an id and returns them in order', () => {
    const course = makeCourse({ confirmedAt: '2026-01-06T00:00:00.000Z' });

    expect(course).toMatchObject({
      id: 'bio-1',
      name: 'Biology',
      createdAt: '2026-01-05T10:00:00.000Z',
      confirmedAt: '2026-01-06T00:00:00.000Z',
      mode: null,
    });
    expect(course.modules.map((m) => m.name)).toEqual(['Cells', 'Genetics']);
    expect(conceptNames(course)).toEqual([['Membranes', 'Organelles'], ['DNA']]);
    expect(course.modules[0].assessmentDates).toEqual([
      { type: 'quiz', date: '2026-02-01', description: 'Quiz 1' },
    ]);

    const ids = course.modules.flatMap((m) => [m.id, ...m.concepts.map((c) => c.id)]);
    expect(ids.every((id) => typeof id === 'string' && id.length > 0)).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
    expect(getCourse('bio-1')).toEqual(course);
  });

  test('omits confirmedAt until the course is confirmed', () => {
    expect('confirmedAt' in makeCourse()).toBe(false);
  });

  test('defaults a missing difficulty to 3 and rounds and clamps others to 1-5', () => {
    const course = makeCourse({
      modules: [
        {
          name: 'M',
          concepts: [
            { name: 'missing' },
            { name: 'round', difficulty: 3.6 },
            { name: 'low', difficulty: -2 },
            { name: 'high', difficulty: 99 },
            { name: 'text', difficulty: 'hard' },
          ],
        },
      ],
    });
    expect(course.modules[0].concepts.map((c) => c.difficulty)).toEqual([3, 4, 1, 5, 3]);
    expect(course.modules[0].assessmentDates).toEqual([]);
  });
});

describe('listCourses and getCourse', () => {
  test('lists courses ordered by id', () => {
    makeCourse({ id: 'b' });
    makeCourse({ id: 'a' });
    expect(listCourses().map((c) => c.id)).toEqual(['a', 'b']);
  });

  test('returns null for an unknown course', () => {
    expect(getCourse('nope')).toBeNull();
  });
});

describe('updateModules', () => {
  test('renames the course only when given a name', () => {
    const { modules } = makeCourse();
    expect(updateModules('bio-1', modules, { name: 'Life science' }).name).toBe('Life science');
    expect(updateModules('bio-1', modules).name).toBe('Life science');
  });

  test('keeps concept ids when concepts are renamed and reordered', () => {
    const original = makeCourse();
    const [cells, genetics] = original.modules;

    const updated = updateModules('bio-1', [
      { ...genetics, name: 'Heredity' },
      {
        ...cells,
        concepts: [
          { ...cells.concepts[1], name: 'Organelles II' },
          { ...cells.concepts[0], difficulty: 5 },
        ],
      },
    ]);

    expect(updated.modules.map((m) => m.id)).toEqual([genetics.id, cells.id]);
    expect(updated.modules[0].name).toBe('Heredity');
    expect(updated.modules[1].concepts).toEqual([
      { id: cells.concepts[1].id, name: 'Organelles II', difficulty: 4 },
      { id: cells.concepts[0].id, name: 'Membranes', difficulty: 5 },
    ]);
    expect(getCourse('bio-1')).toEqual(updated);
  });

  test('removes concepts left out and adds new ones', () => {
    const original = makeCourse();
    const [cells, genetics] = original.modules;

    const updated = updateModules('bio-1', [
      { ...cells, concepts: [cells.concepts[0], { name: 'Mitosis', difficulty: 2 }] },
      { ...genetics, concepts: [] },
    ]);

    expect(conceptNames(updated)).toEqual([['Membranes', 'Mitosis'], []]);
    expect(updated.modules[0].concepts[0].id).toBe(cells.concepts[0].id);
    expect(updated.modules[0].concepts[1].id).not.toBe(cells.concepts[1].id);
    expect(count('concepts')).toBe(2);
  });

  test('removes modules left out, with their concepts and assessments', () => {
    const original = makeCourse();
    updateModules('bio-1', [original.modules[0]]);
    expect(count('modules')).toBe(1);
    expect(count('concepts')).toBe(2);
    expect(count('assessments')).toBe(1);
  });

  test('replaces assessments and keeps a concept that moves to another module', () => {
    const [cells, genetics] = makeCourse().modules;
    const moved = cells.concepts[1];

    const updated = updateModules('bio-1', [
      {
        ...cells,
        concepts: [cells.concepts[0]],
        assessmentDates: [{ type: 'exam', date: '2026-03-01', description: 'Midterm' }],
      },
      { ...genetics, concepts: [...genetics.concepts, moved] },
    ]);

    expect(updated.modules[0].assessmentDates).toEqual([
      { type: 'exam', date: '2026-03-01', description: 'Midterm' },
    ]);
    expect(updated.modules[1].concepts.map((c) => c.id)).toContain(moved.id);
    expect(count('assessments')).toBe(1);
  });

  test('gives a new id to an unknown, foreign or repeated concept id', () => {
    const original = makeCourse();
    const other = makeCourse({
      id: 'chem-1',
      name: 'Chemistry',
      modules: [{ name: 'Atoms', concepts: [{ name: 'Electrons', difficulty: 3 }] }],
    });
    const foreign = other.modules[0].concepts[0];
    const [cells] = original.modules;
    const kept = cells.concepts[0];

    const updated = updateModules('bio-1', [
      {
        name: 'Cells',
        id: cells.id,
        concepts: [
          { id: 'made-up', name: 'Unknown', difficulty: 1 },
          { id: foreign.id, name: 'Foreign', difficulty: 1 },
          { id: kept.id, name: 'First', difficulty: 1 },
          { id: kept.id, name: 'Repeat', difficulty: 1 },
        ],
      },
    ]);

    const ids = updated.modules[0].concepts.map((c) => c.id);
    expect(ids[2]).toBe(kept.id);
    expect(ids.filter((id) => id === kept.id)).toHaveLength(1);
    expect(ids).not.toContain('made-up');
    expect(ids).not.toContain(foreign.id);
    expect(new Set(ids).size).toBe(4);

    // The other course is untouched.
    expect(getCourse('chem-1')).toEqual(other);
  });

  test('gives a new id to an unknown, foreign or repeated module id', () => {
    const original = makeCourse();
    const other = makeCourse({
      id: 'chem-1',
      name: 'Chemistry',
      modules: [{ name: 'Atoms', concepts: [] }],
    });

    const updated = updateModules('bio-1', [
      { id: original.modules[0].id, name: 'A', concepts: [] },
      { id: original.modules[0].id, name: 'Repeat', concepts: [] },
      { id: other.modules[0].id, name: 'Foreign', concepts: [] },
      { id: 'made-up', name: 'Unknown', concepts: [] },
    ]);

    const ids = updated.modules.map((m) => m.id);
    expect(ids[0]).toBe(original.modules[0].id);
    expect(new Set(ids).size).toBe(4);
    expect(ids).not.toContain(other.modules[0].id);
    expect(getCourse('chem-1')).toEqual(other);
  });

  test('sets confirmedAt only when given', () => {
    makeCourse();
    const same = updateModules('bio-1', []);
    expect('confirmedAt' in same).toBe(false);

    const confirmed = updateModules('bio-1', [], { confirmedAt: '2026-01-07T00:00:00.000Z' });
    expect(confirmed.confirmedAt).toBe('2026-01-07T00:00:00.000Z');
    expect(updateModules('bio-1', []).confirmedAt).toBe('2026-01-07T00:00:00.000Z');
  });

  test('returns null for an unknown course', () => {
    expect(updateModules('nope', [])).toBeNull();
  });
});

describe('deleteCourse', () => {
  test('removes the course with its modules and concepts', () => {
    makeCourse();
    makeCourse({ id: 'chem-1' });
    expect(count('concepts')).toBe(6);

    expect(deleteCourse('bio-1')).toBe(true);
    expect(getCourse('bio-1')).toBeNull();
    expect(count('courses')).toBe(1);
    expect(count('modules')).toBe(2);
    expect(count('concepts')).toBe(3);
    expect(count('assessments')).toBe(1);

    expect(deleteCourse('bio-1')).toBe(false);
  });
});

// ── preferences ──────────────────────────────────────────────────────────────

describe('preferences', () => {
  test('are null before the first save', () => {
    expect(getPreferences()).toBeNull();
  });

  test('round-trip available days and daily hours', () => {
    const saved = savePreferences({
      availableDays: ['Mon', 'Wed'],
      dailyHours: 2.5,
      courseModes: {},
    });
    expect(saved).toEqual({ availableDays: ['Mon', 'Wed'], dailyHours: 2.5, courseModes: {} });
    expect(getPreferences()).toEqual(saved);

    savePreferences({ availableDays: ['Fri'], dailyHours: 1, courseModes: {} });
    expect(getPreferences()).toMatchObject({ availableDays: ['Fri'], dailyHours: 1 });
  });

  test('merges course modes and ignores unknown courses', () => {
    makeCourse({ id: 'a' });
    makeCourse({ id: 'b' });
    const base = { availableDays: ['Mon'], dailyHours: 2 };

    savePreferences({ ...base, courseModes: { a: 'ahead', b: 'on-pace', ghost: 'ahead' } });
    expect(getPreferences().courseModes).toEqual({ a: 'ahead', b: 'on-pace' });

    // A course left out of the update keeps its mode.
    savePreferences({ ...base, courseModes: { a: 'on-pace' } });
    expect(getPreferences().courseModes).toEqual({ a: 'on-pace', b: 'on-pace' });
    expect(getCourse('a').mode).toBe('on-pace');
    expect(getCourse('b').mode).toBe('on-pace');
  });

  test('treat missing courseModes as no changes', () => {
    makeCourse({ id: 'a' });
    savePreferences({ availableDays: ['Mon'], dailyHours: 2, courseModes: { a: 'ahead' } });
    savePreferences({ availableDays: ['Tue'], dailyHours: 2 });
    expect(getPreferences().courseModes).toEqual({ a: 'ahead' });
  });
});

describe('course files', () => {
  const SYLLABUS = { name: 'syllabus.pdf', addedAt: '2026-01-05T10:00:00.000Z' };
  const SLIDES = { name: 'Übung 1.pdf', addedAt: '2026-01-12T10:00:00.000Z' };
  const NOTES = { name: 'Pasted text', addedAt: '2026-01-12T10:00:00.000Z' };

  test('are stored with a new course, and are empty without any', () => {
    expect(makeCourse({ files: [SYLLABUS] }).files).toEqual([SYLLABUS]);
    expect(makeCourse({ id: 'bio-2' }).files).toEqual([]);
    expect(listCourses().map((course) => course.files)).toEqual([[SYLLABUS], []]);
  });

  test('are added after the ones already there', () => {
    makeCourse({ files: [SYLLABUS] });
    addCourseFiles('bio-1', [SLIDES, NOTES]);
    addCourseFiles('bio-1', [SYLLABUS]);
    expect(getCourse('bio-1').files).toEqual([SYLLABUS, SLIDES, NOTES, SYLLABUS]);
  });

  test('stay when the modules are saved', () => {
    const course = makeCourse({ files: [SYLLABUS] });
    expect(updateModules('bio-1', course.modules).files).toEqual([SYLLABUS]);
  });

  test('are deleted with the course', () => {
    makeCourse({ files: [SYLLABUS] });
    makeCourse({ id: 'bio-2', files: [SLIDES] });
    deleteCourse('bio-1');
    expect(count('course_files')).toBe(1);
  });
});
