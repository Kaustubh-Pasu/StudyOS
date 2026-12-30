const os = require('os');
const fs = require('fs');
const path = require('path');

const { DatabaseSync } = require('node:sqlite');
const { getDb, closeDb } = require('../db');
const { databasePath } = require('../lib/paths');
const { listCourses, getCourse, deleteCourse } = require('../db/courses');
const { getPreferences } = require('../db/preferences');
const { getSchedule, getPlan, getFinished } = require('../db/plan');

let tmpDir;
let warn;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyos-import-test-'));
  process.env.DATA_DIR = tmpDir;
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  closeDb();
  warn.mockRestore();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

// ── helpers ──────────────────────────────────────────────────────────────────

function writeJson(relativePath, value) {
  const file = path.join(tmpDir, relativePath);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value, null, 2));
  return file;
}

function oldCourse(overrides = {}) {
  return {
    id: 'bio-1',
    name: 'Biology',
    createdAt: '2026-01-05T10:00:00.000Z',
    confirmedAt: '2026-01-05T10:05:00.000Z',
    modules: [
      {
        name: 'Cells',
        concepts: [
          { name: 'Membranes', difficulty: 2 },
          { name: 'Organelles', difficulty: 4 },
        ],
        assessmentDates: [{ type: 'quiz', date: '2026-02-01', description: 'Quiz 1' }],
      },
    ],
    ...overrides,
  };
}

function task(conceptName, completed = false, courseId = 'bio-1') {
  return { id: `old-${conceptName}`, conceptName, courseName: 'Biology', courseId, difficulty: 3, completed };
}

function conceptIds(courseId) {
  return getCourse(courseId).modules.flatMap((m) => m.concepts.map((c) => [c.name, c.id]));
}

// ── tests ────────────────────────────────────────────────────────────────────

describe('importing existing JSON data', () => {
  test('imports courses, preferences, planned and finished work', () => {
    writeJson('courses/bio-1.json', oldCourse());
    writeJson('preferences.json', {
      availableDays: ['Monday', 'Friday'],
      dailyHours: 2,
      courseModes: { 'bio-1': 'ahead' },
    });
    writeJson('schedule.json', {
      '2026-01-12': [task('Membranes', true), task('Organelles')],
    });

    getDb();

    const course = getCourse('bio-1');
    expect(course).toMatchObject({
      id: 'bio-1',
      name: 'Biology',
      createdAt: '2026-01-05T10:00:00.000Z',
      confirmedAt: '2026-01-05T10:05:00.000Z',
      mode: 'ahead',
    });
    expect(course.files).toEqual([]);
    expect(course.modules[0].concepts.map((c) => c.name)).toEqual(['Membranes', 'Organelles']);
    expect(course.modules[0].assessmentDates).toHaveLength(1);
    expect(getPreferences()).toEqual({
      availableDays: ['Monday', 'Friday'],
      dailyHours: 2,
      courseModes: { 'bio-1': 'ahead' },
    });

    const ids = Object.fromEntries(conceptIds('bio-1'));
    expect(getFinished()).toEqual([
      { conceptId: ids.Membranes, difficulty: 2, finishedOn: '2026-01-12' },
    ]);
    expect(getPlan()).toEqual([{ conceptId: ids.Organelles, date: '2026-01-12', position: 1 }]);
    expect(Object.keys(getSchedule())).toEqual(['2026-01-12']);
    expect(warn).not.toHaveBeenCalled();
  });

  test('marks every concept with a repeated name finished', () => {
    writeJson(
      'courses/bio-1.json',
      oldCourse({
        modules: [
          { name: 'A', concepts: [{ name: 'Review', difficulty: 1 }], assessmentDates: [] },
          { name: 'B', concepts: [{ name: 'Review', difficulty: 1 }], assessmentDates: [] },
        ],
      })
    );
    writeJson('schedule.json', {
      '2026-01-12': [task('Review', true)],
      '2026-01-14': [task('Review', false)],
    });

    getDb();

    expect(getFinished()).toHaveLength(2);
    expect(getPlan()).toEqual([]);
    expect(getFinished().map((f) => f.finishedOn)).toEqual(['2026-01-12', '2026-01-12']);
    expect(warn).not.toHaveBeenCalled();
  });

  test('gives unfinished repeated names to same-named concepts in course order', () => {
    writeJson(
      'courses/bio-1.json',
      oldCourse({
        modules: [
          { name: 'A', concepts: [{ name: 'Review' }], assessmentDates: [] },
          { name: 'B', concepts: [{ name: 'Review' }], assessmentDates: [] },
        ],
      })
    );
    writeJson('schedule.json', {
      '2026-01-12': [task('Review')],
      '2026-01-14': [task('Review')],
    });

    getDb();

    const [first, second] = getCourse('bio-1').modules.map((m) => m.concepts[0].id);
    expect(getPlan()).toEqual([
      { conceptId: first, date: '2026-01-12', position: 0 },
      { conceptId: second, date: '2026-01-14', position: 0 },
    ]);
  });

  test('leaves the original files unchanged', () => {
    const files = [
      writeJson('courses/bio-1.json', oldCourse()),
      writeJson('preferences.json', { availableDays: ['Monday'], dailyHours: 1, courseModes: {} }),
      writeJson('schedule.json', { '2026-01-12': [task('Membranes', true)] }),
    ];
    const before = files.map((f) => fs.readFileSync(f, 'utf8'));

    getDb();

    expect(files.map((f) => fs.readFileSync(f, 'utf8'))).toEqual(before);
    expect(fs.readdirSync(path.join(tmpDir, 'courses'))).toEqual(['bio-1.json']);
  });

  test('does not import again on the next start', () => {
    writeJson('courses/bio-1.json', oldCourse());
    getDb();
    expect(deleteCourse('bio-1')).toBe(true);

    closeDb();
    getDb();

    expect(listCourses()).toEqual([]);
  });

  test('names an unreadable file and imports nothing', () => {
    // zzz.json sorts after bio-1.json, so bio-1 is already inserted when the
    // failure hits and only a rollback can remove it.
    writeJson('courses/bio-1.json', oldCourse());
    writeJson('preferences.json', { availableDays: ['Monday'], dailyHours: 1, courseModes: {} });
    const bad = writeJson('courses/zzz.json', '{');

    expect(() => getDb()).toThrow(/zzz\.json/);
    closeDb();
    const probe = new DatabaseSync(databasePath());
    expect(probe.prepare('PRAGMA user_version').get().user_version).toBe(0);
    expect(probe.prepare('SELECT COUNT(*) AS n FROM sqlite_master').get().n).toBe(0);
    probe.close();

    fs.writeFileSync(bad, JSON.stringify(oldCourse({ id: 'chem-1', name: 'Chemistry' })));
    expect(listCourses().map((c) => c.id)).toEqual(['bio-1', 'chem-1']);
    expect(getPreferences()).toMatchObject({ availableDays: ['Monday'], dailyHours: 1 });
  });

  test.each(['preferences.json', 'schedule.json'])('leaves no tables behind when %s is bad', (name) => {
    writeJson('courses/bio-1.json', oldCourse());
    writeJson(name, '{ not json');

    expect(() => getDb()).toThrow(name);

    const probe = new DatabaseSync(databasePath());
    expect(probe.prepare('PRAGMA user_version').get().user_version).toBe(0);
    expect(probe.prepare('SELECT COUNT(*) AS n FROM sqlite_master').get().n).toBe(0);
    probe.close();
  });

  test('rolls back everything when a later file is bad, then imports it all once fixed', () => {
    writeJson('courses/bio-1.json', oldCourse());
    writeJson('schedule.json', { '2026-01-12': [task('Membranes', true)] });
    const prefs = writeJson('preferences.json', '{ not json');

    expect(() => getDb()).toThrow(/preferences\.json/);

    fs.writeFileSync(
      prefs,
      JSON.stringify({ availableDays: ['Friday'], dailyHours: 3, courseModes: { 'bio-1': 'ahead' } })
    );
    expect(listCourses().map((c) => c.id)).toEqual(['bio-1']);
    expect(getPreferences()).toEqual({
      availableDays: ['Friday'],
      dailyHours: 3,
      courseModes: { 'bio-1': 'ahead' },
    });
    expect(getFinished()).toHaveLength(1);
  });

  test('names a course file without a modules array', () => {
    writeJson('courses/odd.json', { id: 'odd', name: 'Odd' });
    expect(() => getDb()).toThrow(/odd\.json/);
  });

  test('names a preferences file with unusable values', () => {
    writeJson('preferences.json', { availableDays: [], dailyHours: 2 });
    expect(() => getDb()).toThrow(/preferences\.json/);
  });

  test('starts empty when there are no old files', () => {
    getDb();

    expect(listCourses()).toEqual([]);
    expect(getPreferences()).toBeNull();
    expect(getSchedule()).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  test('uses the file name when a course has no id, and ignores other files', () => {
    const { id, ...withoutId } = oldCourse();
    writeJson('courses/physics-9.json', withoutId);
    writeJson('courses/physics-9.json.tmp', '{ half written');
    writeJson('courses/notes.txt', 'hello');

    getDb();

    expect(listCourses().map((c) => c.id)).toEqual(['physics-9']);
  });

  test('uses the file name when the course id is not a safe id', () => {
    writeJson('courses/physics-9.json', { ...oldCourse(), id: 'has spaces/../x' });

    getDb();

    expect(listCourses().map((c) => c.id)).toEqual(['physics-9']);
  });

  test('names a course file with no usable id', () => {
    writeJson('courses/bad name.json', { ...oldCourse(), id: 'also bad' });
    expect(() => getDb()).toThrow(/bad name\.json/);
  });

  test('skips schedule tasks whose concept no longer exists and logs how many', () => {
    writeJson('courses/bio-1.json', oldCourse());
    writeJson('schedule.json', {
      '2026-01-12': [
        task('Membranes'),
        task('Membranes'), // more tasks than concepts with this name
        task('Removed concept'),
        task('Membranes', false, 'deleted-course'),
      ],
    });

    getDb();

    expect(getPlan()).toHaveLength(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(/3/);
  });

  it('skips tasks on a date that does not exist', () => {
    writeJson('courses/bio-1.json', oldCourse());
    writeJson('schedule.json', { '2026-02-30': [task('Membranes', true), task('Organelles')] });

    getDb();

    expect(getFinished()).toEqual([]);
    expect(getPlan()).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('skipped 2 scheduled task(s)'));
  });

  it('refuses hours too large to be a number', () => {
    writeJson('preferences.json', '{"availableDays":["Monday"],"dailyHours":1e999}');
    expect(() => getDb()).toThrow('preferences.json');
  });
});
