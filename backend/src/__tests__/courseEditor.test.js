// The scheduler is the real one; the wrapper only lets one test make it fail.
jest.mock('../services/scheduler', () => {
  const real = jest.requireActual('../services/scheduler');
  return { ...real, buildPlan: jest.fn(real.buildPlan) };
});

const { buildPlan } = require('../services/scheduler');
const { describeCourse, saveOutline } = require('../services/courseEditor');
const { rebuildPlan } = require('../services/planner');
const { createCourse, getCourse, listCourses, deleteCourse } = require('../db/courses');
const { savePreferences } = require('../db/preferences');
const { getPlan, getFinished, completeConcept } = require('../db/plan');
const { useTempData } = require('./helpers/tempData');

useTempData();

const TODAY = '2026-07-06'; // a Monday
const ALL_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const QUIZ = { type: 'quiz', date: null, description: '' };

// Two modules with two topics each, an hour a topic and two hours a day. The
// midterm covers Arrays and the final covers both.
function makeCourse({ confirmedAt = '2026-07-01T00:00:00.000Z', extraDates = [] } = {}) {
  const final = { type: 'final', date: '2026-07-20', description: '' };
  return createCourse({
    id: 'cs-1',
    name: 'CS 1',
    confirmedAt,
    modules: [
      {
        name: 'Arrays',
        concepts: [{ name: 'Sorting', difficulty: 2 }, { name: 'Searching', difficulty: 2 }],
        assessmentDates: [{ type: 'midterm', date: '2026-07-10', description: '' }, final, ...extraDates],
      },
      {
        name: 'Trees',
        concepts: [{ name: 'Heaps', difficulty: 2 }, { name: 'Tries', difficulty: 2 }],
        assessmentDates: [final],
      },
    ],
  });
}

function setPrefs() {
  savePreferences({ availableDays: ALL_DAYS, dailyHours: 2 });
}

// What the editor sends when nothing was changed.
function makeBody() {
  const { version, name, modules, dates } = structuredClone(describeCourse(getCourse('cs-1')));
  return {
    version,
    name,
    modules: modules.map(({ id, name: moduleName, concepts }) => ({ id, name: moduleName, concepts })),
    dates,
    removedConcepts: [],
    removedDates: [],
  };
}

const save = (body) => saveOutline('cs-1', body, TODAY);
const idOf = (name) =>
  getCourse('cs-1').modules.flatMap((m) => m.concepts).find((c) => c.name === name).id;
const plannedDate = (conceptId) => getPlan().find((entry) => entry.conceptId === conceptId)?.date;
const everything = () => [getCourse('cs-1'), getPlan(), getFinished()];

// Sorting is finished; the rest is planned.
function makePlannedCourse(options) {
  makeCourse(options);
  setPrefs();
  rebuildPlan(TODAY);
  completeConcept(idOf('Sorting'), TODAY);
}

test('describes a course for the editor', () => {
  makePlannedCourse();
  const course = getCourse('cs-1');
  expect(describeCourse(course)).toEqual({
    ...course,
    courseId: 'cs-1',
    version: expect.stringMatching(/^[0-9a-f]{64}$/),
    dates: [
      expect.objectContaining({ id: 'D1', type: 'midterm', modules: [course.modules[0].id] }),
      expect.objectContaining({ id: 'D2', type: 'final', modules: course.modules.map((m) => m.id) }),
    ],
    finishedIds: [idOf('Sorting')],
  });
});

test('lists only the finished topics of that course', () => {
  makePlannedCourse();
  const other = createCourse({ id: 'b', name: 'B', modules: [{ name: 'M', concepts: [] }] });
  expect(describeCourse(other).finishedIds).toEqual([]);
});

describe('progress', () => {
  test('renaming, moving and changing difficulty keep finished work', () => {
    makePlannedCourse();
    const finishedBefore = getFinished()[0];
    const body = makeBody();
    const [sorting] = body.modules[0].concepts.splice(0, 1);
    body.modules[1].concepts.push({ ...sorting, name: 'Merge sort', difficulty: 5 });

    const { course } = save(body);

    expect(course.modules[1].concepts[2]).toEqual({ id: sorting.id, name: 'Merge sort', difficulty: 5 });
    expect(course.finishedIds).toEqual([sorting.id]);
    expect(getFinished()).toEqual([{ ...finishedBefore, difficulty: 5 }]);
  });

  test('a refused save changes nothing', () => {
    makePlannedCourse();
    const before = everything();
    const body = makeBody();
    body.name = 'Renamed';
    body.modules[0].concepts.shift();
    expect(() => save(body)).toThrow('"Sorting" is missing from this save. Nothing was changed.');
    expect(everything()).toEqual(before);
  });

  test('a topic finished after the editor opened is refused with 409', () => {
    makePlannedCourse();
    const body = makeBody();
    const [removed] = body.modules[1].concepts.splice(0, 1);
    body.removedConcepts = [{ id: removed.id, finished: false }];
    completeConcept(removed.id, TODAY);
    const before = everything();
    expect(() => save(body)).toThrow(expect.objectContaining({ status: 409 }));
    expect(everything()).toEqual(before);
  });

  test('an old version is refused with 409 and the newer topic stays', () => {
    makePlannedCourse();
    const oldTab = makeBody();
    const newTab = makeBody();
    newTab.modules[0].concepts.push({ key: 'new-1', name: 'Hashing', difficulty: 1 });
    save(newTab);

    expect(() => save(oldTab)).toThrow(
      expect.objectContaining({
        status: 409,
        message:
          'This course was changed somewhere else. ' +
          'Load the latest version and make your changes again.',
      })
    );
    expect(idOf('Hashing')).toBeDefined();
  });

  test('finishing a topic does not change the version', () => {
    makePlannedCourse();
    const { version } = describeCourse(getCourse('cs-1'));
    completeConcept(idOf('Heaps'), TODAY);
    expect(describeCourse(getCourse('cs-1')).version).toBe(version);
  });

  test('removing a listed finished topic deletes only its progress', () => {
    makePlannedCourse();
    completeConcept(idOf('Heaps'), TODAY);
    const heaps = idOf('Heaps');
    const body = makeBody();
    const [removed] = body.modules[0].concepts.splice(0, 1);
    body.removedConcepts = [{ id: removed.id, finished: true }];

    save(body);

    expect(getFinished().map((f) => f.conceptId)).toEqual([heaps]);
  });
});

describe('the plan', () => {
  test('changing an exam date rebuilds the plan', () => {
    makePlannedCourse();
    const heaps = idOf('Heaps');
    expect(plannedDate(heaps) > plannedDate(idOf('Searching'))).toBe(true);
    const body = makeBody();
    // An earlier exam for Trees puts it ahead of Arrays.
    body.dates.push({ key: 'new-1', ...QUIZ, date: '2026-07-08', modules: [body.modules[1].id] });

    const result = save(body);

    expect(result.plan).toBe('updated');
    expect(getPlan()[0].conceptId).toBe(heaps);
  });

  test('a new topic gets a day', () => {
    makePlannedCourse();
    const body = makeBody();
    body.modules[0].concepts.push({ key: 'new-1', name: 'Hashing', difficulty: 2 });
    expect(save(body).plan).toBe('updated');
    expect(plannedDate(idOf('Hashing'))).toBeDefined();
  });

  test('a new module under the final is planned before it or reported', () => {
    makePlannedCourse();
    const addModule = (size) => {
      const body = makeBody();
      body.modules.push({
        key: 'new-1',
        name: `Graphs ${size}`,
        concepts: Array.from({ length: size }, (_, i) => ({ key: `new-${i + 2}`, name: `G${size}-${i}`, difficulty: 4 })),
      });
      body.dates.find((d) => d.type === 'final').modules.push('new-1');
      return save(body);
    };

    expect(addModule(2).warnings.assessments).toEqual([]);
    expect(getPlan().every((entry) => entry.date < '2026-07-20')).toBe(true);

    expect(addModule(30).warnings.assessments).toContainEqual(
      expect.objectContaining({ type: 'final', date: '2026-07-20' })
    );
  });

  test('moving a topic across a module boundary rebuilds the plan', () => {
    makePlannedCourse();
    const body = makeBody();
    body.modules[1].concepts.unshift(body.modules[0].concepts.pop());
    expect(save(body).plan).toBe('updated');
  });

  test('a rename returns unchanged and leaves the plan alone', () => {
    makePlannedCourse();
    const before = getPlan();
    const body = makeBody();
    body.name = 'CS 1B';
    body.modules[0].name = 'Lists';
    body.modules[0].concepts[0].name = 'Quicksort';

    // A rebuild on a later day would move every date.
    const result = saveOutline('cs-1', body, '2026-07-09');

    expect(result.plan).toBe('unchanged');
    expect(result.course.name).toBe('CS 1B');
    expect(getPlan()).toEqual(before);
  });

  test('the first save sets confirmedAt and plans the course; a later one keeps confirmedAt', () => {
    makeCourse({ confirmedAt: null });
    setPrefs();

    const first = save(makeBody());

    expect(first.course.confirmedAt).toEqual(expect.any(String));
    expect(first.plan).toBe('updated');
    expect(getPlan()).toHaveLength(4);

    const body = makeBody();
    body.name = 'Later';
    expect(save(body).course.confirmedAt).toBe(first.course.confirmedAt);
  });

  test('without study days the edit is saved and plan is needs_setup', () => {
    makeCourse();
    const body = makeBody();
    body.modules[0].concepts[0].difficulty = 5;
    const result = save(body);
    expect(result.plan).toBe('needs_setup');
    expect(result.warnings).toEqual({ assessments: [], fix: null });
    expect(getCourse('cs-1').modules[0].concepts[0].difficulty).toBe(5);
  });

  test('if the rebuild fails unexpectedly the edit is not saved', () => {
    makePlannedCourse();
    const before = everything();
    const body = makeBody();
    body.modules[0].concepts[0].difficulty = 5;
    buildPlan.mockImplementationOnce(() => { throw new Error('boom'); });
    expect(() => save(body)).toThrow('boom');
    expect(everything()).toEqual(before);
  });
});

test('two identical undated rows in one module both survive a save', () => {
  makeCourse({ extraDates: [QUIZ, QUIZ] });
  const body = makeBody();
  body.name = 'Renamed';
  save(body);
  expect(getCourse('cs-1').modules[0].assessmentDates.filter((d) => d.type === 'quiz')).toEqual([QUIZ, QUIZ]);
});

test('saving a deleted course is 404 and creates nothing', () => {
  makeCourse();
  const body = makeBody();
  deleteCourse('cs-1');
  expect(() => save(body)).toThrow(expect.objectContaining({ status: 404, message: 'Course not found.' }));
  expect(listCourses()).toEqual([]);
});

describe('new files', () => {
  const names = (course) => course.files.map((file) => file.name);

  test('are stored after the ones already there', () => {
    makePlannedCourse();
    const first = save({ ...makeBody(), newFiles: ['week5-slides.pdf'] });
    const second = save({ ...makeBody(), newFiles: [' Übung 1.pdf ', 'Pasted text'] });

    expect(names(first.course)).toEqual(['week5-slides.pdf']);
    expect(names(second.course)).toEqual(['week5-slides.pdf', 'Übung 1.pdf', 'Pasted text']);
    expect(names(getCourse('cs-1'))).toEqual(names(second.course));
    const { addedAt } = second.course.files[0];
    expect(new Date(addedAt).toISOString()).toBe(addedAt);
  });

  test('change neither the version nor the plan on their own', () => {
    makePlannedCourse();
    const body = makeBody();
    const planBefore = getPlan();
    const { course, plan } = save({ ...body, newFiles: ['notes.pdf'] });

    expect(course.version).toBe(body.version);
    expect(plan).toBe('unchanged');
    expect(getPlan()).toEqual(planBefore);
  });

  test('are not stored by a refused save', () => {
    makePlannedCourse();
    const body = { ...makeBody(), newFiles: ['notes.pdf'] };
    body.modules[0].concepts.pop(); // not listed as removed
    const before = everything();

    expect(() => save(body)).toThrow('is missing from this save');
    expect(everything()).toEqual(before);
  });
});
