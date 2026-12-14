const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { getDb, closeDb } = require('../db');
const { getCourse, listCourses } = require('../db/courses');
const { getPreferences } = require('../db/preferences');
const { getPlan, getFinished } = require('../db/plan');
const { databasePath } = require('../lib/paths');
const { useTempData } = require('./helpers/tempData');

// Opening a database that an earlier release created.

const dataDir = useTempData();

const VERSION_1 = fs.readFileSync(path.join(__dirname, 'fixtures', 'schema-v1.sql'), 'utf8');
const VERSION_1_TABLES = [
  'courses', 'modules', 'concepts', 'assessments', 'preferences', 'plan', 'completions',
];

// Two courses, one of them with a planned and a finished concept.
const VERSION_1_ROWS = `
  INSERT INTO courses VALUES
    ('cs', 'CS 101', 'ahead', '2026-12-01T00:00:00.000Z', '2026-12-01T00:05:00.000Z'),
    ('bio', 'Biology', NULL, NULL, NULL);
  INSERT INTO modules VALUES ('m1', 'cs', 0, 'Recursion'), ('m2', 'cs', 1, 'Graphs'), ('m3', 'bio', 0, 'Cells');
  INSERT INTO concepts VALUES
    ('c1', 'm1', 0, 'Base cases', 2), ('c2', 'm1', 1, 'Call stack', 3), ('c3', 'm3', 0, 'Membranes', 1);
  INSERT INTO assessments (module_id, position, type, date, description) VALUES
    ('m1', 0, 'exam', '2027-02-10', 'Midterm'), ('m1', 1, 'final', 'TBD', NULL), ('m2', 0, 'final', 'TBD', NULL);
  INSERT INTO preferences VALUES (1, '["Monday","Friday"]', 2.5);
  INSERT INTO plan VALUES ('c2', '2026-12-18', 0);
  INSERT INTO completions VALUES ('c1', '2026-12-14', 0, '2026-12-15');
`;

// Uses the database file directly, so StudyOS doesn't upgrade it first.
function withFile(use) {
  const file = new DatabaseSync(databasePath());
  try {
    return use(file);
  } finally {
    file.close();
  }
}

function createVersion1(extraSql = '') {
  withFile((file) => file.exec(VERSION_1 + VERSION_1_ROWS + extraSql));
}

function readVersion1Tables() {
  return withFile((file) =>
    VERSION_1_TABLES.map((table) => [table, file.prepare(`SELECT * FROM ${table} ORDER BY 1`).all()])
  );
}

const readVersion = () =>
  withFile((file) => file.prepare('PRAGMA user_version').get().user_version);

const readSchema = () =>
  withFile((file) => file.prepare('SELECT type, name, sql FROM sqlite_master ORDER BY name').all());

describe('upgrading a version 1 database', () => {
  test('keeps every row', () => {
    createVersion1();
    const before = readVersion1Tables();

    getDb();
    closeDb();

    expect(readVersion()).toBe(2);
    expect(readVersion1Tables()).toEqual(before);
    expect(before.every(([, rows]) => rows.length > 0)).toBe(true);
  });

  test('shows the same courses, hours, plan and finished work', () => {
    createVersion1();

    expect(listCourses().map((course) => [course.id, course.files])).toEqual([['bio', []], ['cs', []]]);
    expect(getCourse('cs').modules[0].assessmentDates[1].date).toBe('TBD');
    expect(getPreferences()).toEqual({
      availableDays: ['Monday', 'Friday'],
      dailyHours: 2.5,
      courseModes: { cs: 'ahead' },
    });
    expect(getPlan()).toEqual([{ conceptId: 'c2', date: '2026-12-18', position: 0 }]);
    expect(getFinished()).toEqual([{ conceptId: 'c1', difficulty: 2, finishedOn: '2026-12-15' }]);
  });

  test('does not import old JSON files left beside it', () => {
    createVersion1();
    fs.mkdirSync(path.join(dataDir(), 'courses'));
    fs.writeFileSync(
      path.join(dataDir(), 'courses', 'old.json'),
      JSON.stringify({ id: 'old', name: 'Old', modules: [] })
    );

    expect(listCourses().map((course) => course.id)).toEqual(['bio', 'cs']);
  });

  test('leaves the database as it was when the upgrade fails', () => {
    createVersion1('CREATE TABLE course_files (unexpected TEXT);'); // the new table can't be created
    const before = readVersion1Tables();
    const schema = readSchema();

    expect(() => getDb()).toThrow(/course_files/);

    expect(readVersion()).toBe(1);
    expect(readSchema()).toEqual(schema);
    expect(readVersion1Tables()).toEqual(before);
  });

  test('gives the same schema as a new database', () => {
    createVersion1();
    getDb();
    closeDb();
    const upgraded = readSchema();
    fs.rmSync(databasePath());

    getDb();
    closeDb();

    expect(upgraded).toEqual(readSchema());
  });
});
