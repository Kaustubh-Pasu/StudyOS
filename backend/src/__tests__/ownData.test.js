const fs = require('fs');
const path = require('path');
const { createCourse, addCourseFiles, getCourse, listCourses, deleteCourse } = require('../db/courses');
const { getPreferences, savePreferences } = require('../db/preferences');
const { getPlan, getFinished, completeConcept } = require('../db/plan');
const { replaceEverything, addCourses, clearEverything } = require('../db/backup');
const { rebuildPlan } = require('../services/planner');
const { writeSettings } = require('../lib/settings');
const { databasePath } = require('../lib/paths');
const { getDb, closeDb } = require('../db');
const {
  exportData,
  previewImport,
  importData,
  deleteEverything,
  describeStorage,
} = require('../services/ownData');
const { useTempData } = require('./helpers/tempData');

const dataDir = useTempData();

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

  it('does not add the courses when planning them fails', () => {
    const before = exportFile();
    getDb().exec("CREATE TRIGGER boom BEFORE INSERT ON plan BEGIN SELECT RAISE(ABORT, 'boom'); END");

    expect(() => add(file, ['cs'])).toThrow('boom');
    expect(exportFile()).toEqual(before);
  });

  it('rolls back when a write fails part-way', () => {
    const before = exportFile();
    const broken = { ...file.courses[1], name: null };
    expect(() => addCourses([file.courses[0], broken])).toThrow();
    expect(exportFile()).toEqual(before);
  });
});

describe('whether replaced data still needs setup', () => {
  const plannedAfter = (change) => {
    seed();
    const file = exportFile();
    change(file);
    return importData({ mode: 'replace', file }).planned;
  };

  it('does when the file has no study days, even with finished work', () => {
    expect(plannedAfter((file) => { file.preferences = null; })).toBe(false);
  });

  it('does when unfinished work has no planned date', () => {
    expect(plannedAfter((file) => { delete file.courses[0].modules[0].concepts[0].planned; })).toBe(false);
  });

  it('does not when the courses have nothing left to plan', () => {
    expect(plannedAfter((file) => { file.courses.forEach((c) => { c.modules = []; }); })).toBe(true);
  });
});

it('refuses an unknown import mode', () => {
  const file = exportFile();
  expect(() => importData({ mode: 'merge', file })).toThrow(expect.objectContaining({ status: 400 }));
});

// ── files ────────────────────────────────────────────────────────────────────

describe('the files of a course', () => {
  const FILES = [
    { name: 'Übung 1.pdf', addedAt: '2026-12-01T00:00:00.000Z' },
    { name: 'Pasted text', addedAt: '2026-12-09T00:00:00.000Z' },
  ];

  it.each(['replace', 'add'])('come back in order with %s', (mode) => {
    makeCourse('cs', 'CS 101', ['Arrays']);
    addCourseFiles('cs', FILES);
    const file = exportFile();
    clearEverything();

    importData({ mode, file, courseIds: ['cs'], today: TODAY });
    expect(getCourse('cs').files).toEqual(FILES);
  });

  // Exported by the release before files were stored. Never change that file.
  const oldExport = () =>
    JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'export-v1.json'), 'utf8'));

  it('are empty after replacing everything with an older export, which is restored in full', () => {
    const file = oldExport();
    expect(importData({ mode: 'replace', file })).toEqual({ courseCount: 2, planned: true });

    expect(listCourses().map((c) => c.files)).toEqual([[], []]);
    const { courses, preferences } = exportFile();
    expect(preferences).toEqual(file.preferences);
    expect(courses).toEqual(file.courses.map((course) => ({ ...course, files: [] })));
  });

  it('are empty after adding a course from an older export', () => {
    seed();
    const file = oldExport();
    expect(add(file, ['cs-v1'], { includeFinished: true })).toEqual({ courseCount: 1, planned: true });
    expect(getCourse('cs-v1').files).toEqual([]);
    expect(finishedIds()).toContain(conceptsOf('cs-v1')[0].id);
  });
});

// ── what the student added ───────────────────────────────────────────────────

describe('notes, guides, cards, grades, study time and to-dos', () => {
  const GUIDE = { summary: 'S', keyIdeas: ['K'], example: 'E', mistakes: ['M'], questions: [{ question: 'Q', answer: 'A' }] };

  // Puts one of everything on the first topic of CS 101, which is finished.
  function seedStudy() {
    seed();
    const [arrays, trees] = conceptsOf('cs').map(({ id }) => id);
    const run = (sql, ...values) => getDb().prepare(sql).run(...values);
    const addCard = (id, conceptId, kind, front) =>
      run("INSERT INTO cards VALUES (?, ?, ?, ?, 'back', '2026-12-10', '2026-12-20', 8, 2.3, 3, 1)", id, conceptId, kind, front);

    run('INSERT INTO topic_notes VALUES (?, ?, ?)', arrays, 'Fixed size', NOW.toISOString());
    run('INSERT INTO topic_guides VALUES (?, ?, ?)', arrays, JSON.stringify(GUIDE), NOW.toISOString());
    addCard('c1', arrays, 'topic', 'Explain "Arrays" from memory.');
    addCard('c2', arrays, 'card', 'Second?');
    addCard('c3', arrays, 'card', 'First?');
    run("INSERT INTO reviews (card_id, reviewed_on, rating) VALUES ('c2', '2026-12-11', 'again'), ('c1', '2026-12-11', 'good'), ('c2', '2026-12-12', 'good')");
    const addSession = (id, courseId, conceptId, seconds) =>
      run("INSERT INTO sessions VALUES (?, ?, ?, '2026-12-14T09:00:00.000Z', '2026-12-14', ?)", id, courseId, conceptId, seconds);
    addSession('s1', 'cs', trees, 1500);
    addSession('s2', 'cs', null, 600);
    addSession('s3', null, null, 300);
    const addTodo = (id, courseId, title, doneOn) =>
      run("INSERT INTO todos VALUES (?, ?, ?, '2026-12-15', '17:00', ?, '2026-12-10T00:00:00.000Z')", id, courseId, title, doneOn);
    addTodo('t1', 'cs', 'Lab report', null);
    addTodo('t2', 'bio', 'Read', '2026-12-13');
    addTodo('t3', null, 'Call home', null);
    run("INSERT INTO grades VALUES ('g2', 'cs', 1, 'Final', 60, NULL, 100), ('g1', 'cs', 0, 'Quiz', 40, 17.5, 20)");
    run("INSERT INTO grade_targets VALUES ('cs', 90)");
  }

  const inFile = (file, id) => file.courses.find((course) => course.id === id);
  const tableSizes = () =>
    Object.fromEntries(
      ['topic_notes', 'topic_guides', 'cards', 'reviews', 'sessions', 'todos', 'grades', 'grade_targets'].map(
        (table) => [table, getDb().prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n]
      )
    );
  const storedTodos = () =>
    getDb().prepare('SELECT id, course_id AS courseId FROM todos ORDER BY id').all().map((row) => ({ ...row }));

  it('are exported', () => {
    seedStudy();
    const file = exportFile();
    const cs = inFile(file, 'cs');
    const [arrays, trees] = cs.modules[0].concepts;

    expect(arrays).toMatchObject({ notes: 'Fixed size', guide: GUIDE });
    expect(arrays.cards.map(({ front }) => front)).toEqual(['Explain "Arrays" from memory.', 'Second?', 'First?']);
    expect(arrays.cards[1]).toEqual({
      kind: 'card', front: 'Second?', back: 'back', createdOn: '2026-12-10', dueOn: '2026-12-20',
      intervalDays: 8, ease: 2.3, reps: 3, lapses: 1,
      reviews: [{ reviewedOn: '2026-12-11', rating: 'again' }, { reviewedOn: '2026-12-12', rating: 'good' }],
    });
    expect(trees).not.toHaveProperty('cards');
    expect(cs.grades).toEqual({
      target: 90,
      items: [
        { name: 'Quiz', weight: 40, score: 17.5, maxScore: 20 },
        { name: 'Final', weight: 60, score: null, maxScore: 100 },
      ],
    });
    expect(cs.sessions.map(({ topic, seconds }) => [topic, seconds])).toEqual([[[0, 1], 1500], [null, 600]]);
    expect(file.sessions).toEqual([{ startedAt: '2026-12-14T09:00:00.000Z', studiedOn: '2026-12-14', seconds: 300 }]);
    expect(file.todos.map(({ id, courseId }) => [id, courseId])).toEqual([['t1', 'cs'], ['t2', 'bio'], ['t3', null]]);
  });

  it('are restored exactly by replace, and nothing old stays', () => {
    seedStudy();
    const file = exportFile();
    const sizes = tableSizes();
    importData({ mode: 'replace', file });
    expect(exportFile()).toEqual(file);
    expect(tableSizes()).toEqual(sizes);

    importData({ mode: 'replace', file: { app: 'studyos', formatVersion: 1, courses: [] } });
    expect(Object.values(tableSizes()).every((n) => n === 0)).toBe(true);
  });

  it('come with a chosen course, with the learning history when asked', () => {
    seedStudy();
    const file = exportFile();
    clearEverything();
    add(file, ['cs'], { includeFinished: true });

    const after = exportFile();
    const { modules, grades, sessions } = inFile(after, 'cs');
    const before = inFile(file, 'cs');
    expect(modules[0].concepts[0]).toEqual(before.modules[0].concepts[0]);
    expect({ grades, sessions }).toEqual({ grades: before.grades, sessions: before.sessions });
    expect(after.todos.map(({ title }) => title)).toEqual(['Lab report']);
    expect(after).not.toHaveProperty('sessions'); // belongs to no course
  });

  it('come without the learning history otherwise: every card is new', () => {
    seedStudy();
    const file = exportFile();
    clearEverything();
    add(file, ['cs']);

    const cs = inFile(exportFile(), 'cs');
    const [arrays] = cs.modules[0].concepts;
    const fresh = {
      kind: 'card', back: 'back', createdOn: TODAY, dueOn: TODAY, intervalDays: 0, ease: 2.5, reps: 0, lapses: 0, reviews: [],
    };
    expect(arrays).toMatchObject({ notes: 'Fixed size', guide: GUIDE });
    expect(arrays.cards).toEqual([{ ...fresh, front: 'Second?' }, { ...fresh, front: 'First?' }]);
    expect(cs).not.toHaveProperty('sessions');
    expect(cs.grades).toEqual(inFile(file, 'cs').grades);
  });

  it('gives to-dos their course back when a deleted course is added again', () => {
    seedStudy();
    const file = exportFile();
    deleteCourse('cs');
    expect(storedTodos()[0]).toEqual({ id: 't1', courseId: null });

    add(file, ['cs']);
    expect(storedTodos()).toEqual([
      { id: 't1', courseId: 'cs' },
      { id: 't2', courseId: 'bio' },
      { id: 't3', courseId: null },
    ]);
  });

  it('changes nothing when a to-do is bad', () => {
    seedStudy();
    const before = exportFile();
    const file = exportFile();
    file.todos[2].dueTime = 'noon';
    expect(() => importData({ mode: 'replace', file })).toThrow('Call home');
    expect(exportFile()).toEqual(before);
  });

  it('are gone after deleting everything', () => {
    seedStudy();
    deleteEverything();
    expect(Object.values(tableSizes()).every((n) => n === 0)).toBe(true);
  });
});

// ── delete everything ────────────────────────────────────────────────────────

describe('deleteEverything', () => {
  const inData = (name) => path.join(dataDir(), name);

  function writeFile(name, content = '{}') {
    fs.mkdirSync(path.dirname(inData(name)), { recursive: true });
    fs.writeFileSync(inData(name), content);
  }

  it('leaves nothing to come back on the next start', () => {
    writeFile('courses/old-1.json', JSON.stringify({ id: 'old-1', name: 'Old', modules: [] }));
    writeFile('preferences.json', JSON.stringify({ availableDays: ['Monday'], dailyHours: 2 }));
    writeFile('schedule.json');
    expect(listCourses()).toHaveLength(1);

    deleteEverything();
    closeDb();

    expect(listCourses()).toEqual([]);
    expect(getPreferences()).toBeNull();
    expect(fs.readdirSync(dataDir())).toEqual(['studyos.db']);
  });

  it('removes the AI settings and half-written files, but not files that are not ours', () => {
    writeSettings({ provider: 'openai', providers: { openai: { apiKey: 'sk-secret-123' } } });
    writeFile('settings.json.tmp');
    writeFile('courses/old-1.json.tmp');
    writeFile('courses/mine.txt');
    writeFile('notes.txt');

    deleteEverything();

    expect(fs.readdirSync(dataDir()).sort()).toEqual(['courses', 'notes.txt', 'studyos.db']);
    expect(fs.readdirSync(inData('courses'))).toEqual(['mine.txt']);
  });

  it('leaves no deleted text inside the database file', () => {
    makeCourse('cs', 'Distinctive course name', ['Arrays']);
    addCourseFiles('cs', [{ name: 'Distinctive file name.pdf', addedAt: '2026-12-01T00:00:00.000Z' }]);
    expect(fs.readFileSync(databasePath()).includes('Distinctive course name')).toBe(true);
    deleteEverything();
    expect(fs.readFileSync(databasePath()).includes('Distinctive course name')).toBe(false);
  });

  it('works twice in a row', () => {
    seed();
    deleteEverything();
    expect(() => deleteEverything()).not.toThrow();
  });

  it('names a file it could not remove, and still removes the rest', () => {
    seed();
    writeFile('schedule.json');
    fs.mkdirSync(inData('settings.json')); // a folder can't be removed as a file
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => deleteEverything()).toThrow(
      expect.objectContaining({ status: 500, message: expect.stringContaining('settings.json') })
    );
    expect(listCourses()).toEqual([]);
    expect(fs.existsSync(inData('schedule.json'))).toBe(false);
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('settings.json'), expect.any(String));
    logged.mockRestore();
  });

  it('still removes the AI settings when courses/ cannot be read', () => {
    seed();
    writeSettings({ provider: 'openai', providers: { openai: { apiKey: 'sk-secret-123' } } });
    writeFile('courses'); // reading it as a folder fails
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => deleteEverything()).toThrow(
      expect.objectContaining({ status: 500, message: expect.stringContaining('courses/') })
    );
    expect(fs.existsSync(inData('settings.json'))).toBe(false);
    logged.mockRestore();
  });
});

// ── describe storage ─────────────────────────────────────────────────────────

describe('describeStorage', () => {
  const savedEnv = { ...process.env };
  afterEach(() => {
    process.env = { ...savedEnv };
  });

  it('reports the folder, files and counts', () => {
    delete process.env.STUDYOS_IN_DOCKER;
    seed();
    writeSettings({ provider: 'gemini', providers: {} });
    fs.mkdirSync(path.join(dataDir(), 'courses'));
    fs.writeFileSync(path.join(dataDir(), 'courses', 'a.json'), '12345');

    const storage = describeStorage();

    expect(storage).toMatchObject({
      folder: dataDir(),
      inDocker: false,
      counts: { courses: 2, concepts: 5, finished: 1 },
    });
    expect(storage.files).toEqual([
      { name: 'studyos.db', bytes: fs.statSync(databasePath()).size },
      { name: 'settings.json', bytes: expect.any(Number) },
      { name: 'courses/', bytes: 5 },
    ]);
  });

  it('still answers when courses/ cannot be read', () => {
    getDb(); // a new database would try to import courses/ and stop
    fs.writeFileSync(path.join(dataDir(), 'courses'), '');
    expect(describeStorage().files).toContainEqual({ name: 'courses/', bytes: 0 });
  });

  it('says when it runs in Docker', () => {
    process.env.STUDYOS_IN_DOCKER = '1';
    expect(describeStorage().inDocker).toBe(true);
  });

  it('names the providers whose key comes from the environment, never the key', () => {
    process.env.OPENAI_API_KEY = 'sk-env-456';
    process.env.GEMINI_API_KEY = '';
    const storage = describeStorage();
    expect(storage.environmentKeys).toContain('OpenAI');
    expect(storage.environmentKeys).not.toContain('Gemini');
    expect(JSON.stringify(storage)).not.toContain('sk-env-456');
  });
});
