const { createCourse } = require('../db/courses');
const { savePreferences } = require('../db/preferences');
const { getPlan, getFinished, completeConcept, getSchedule } = require('../db/plan');
const { rebuildPlan, getWarnings } = require('../services/planner');
const { RequestError } = require('../lib/errors');
const { useTempData } = require('./helpers/tempData');

useTempData();

const TODAY = '2026-07-06'; // a Monday
const ALL_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function addCourse(id, conceptNames, assessmentDates = []) {
  return createCourse({
    id,
    name: `Course ${id}`,
    modules: [
      {
        name: 'Only module',
        concepts: conceptNames.map((name) => ({ name, difficulty: 2 })),
        assessmentDates,
      },
    ],
  });
}

function conceptIdsOf(course) {
  return course.modules.flatMap((m) => m.concepts.map((c) => c.id));
}

function setPrefs(overrides = {}) {
  savePreferences({ availableDays: ALL_DAYS, dailyHours: 2, courseModes: {}, ...overrides });
}

function scheduledIds() {
  return Object.values(getSchedule() ?? {})
    .flat()
    .map((task) => task.id);
}

describe('rebuildPlan', () => {
  test('plans every unfinished concept and reports counts and warnings', () => {
    addCourse('cs', ['A', 'B', 'C']);
    setPrefs();

    const result = rebuildPlan(TODAY);

    expect(result.taskCount).toBe(3);
    expect(result.daysCount).toBe(2); // 3 x 60 min does not fit in one 2-hour day
    expect(result.warnings).toEqual({ assessments: [], fix: null });
    expect(getPlan()).toHaveLength(3);
  });

  test('progress survives two rebuilds', () => {
    const course = addCourse('cs', ['A', 'B', 'C']);
    setPrefs();
    rebuildPlan(TODAY);
    const [first] = conceptIdsOf(course);
    completeConcept(first, TODAY);

    rebuildPlan(TODAY);
    rebuildPlan(TODAY);

    expect(getFinished().map((f) => f.conceptId)).toEqual([first]);
    const finished = Object.values(getSchedule()).flat().filter((t) => t.completed);
    expect(finished.map((t) => t.id)).toEqual([first]);
  });

  test('a finished concept never appears twice in the schedule', () => {
    const course = addCourse('cs', ['A', 'B', 'C']);
    setPrefs();
    rebuildPlan(TODAY);
    const [first] = conceptIdsOf(course);
    completeConcept(first, TODAY);

    rebuildPlan(TODAY);

    const ids = scheduledIds();
    expect(ids.filter((id) => id === first)).toHaveLength(1);
    expect(getPlan().map((p) => p.conceptId)).not.toContain(first);
  });

  test("adding a second course keeps the first course's progress", () => {
    const first = addCourse('cs', ['A', 'B']);
    setPrefs();
    rebuildPlan(TODAY);
    const [done] = conceptIdsOf(first);
    completeConcept(done, TODAY);

    addCourse('bio', ['X', 'Y']);
    const result = rebuildPlan(TODAY);

    expect(result.taskCount).toBe(3);
    expect(getFinished().map((f) => f.conceptId)).toEqual([done]);
    expect(scheduledIds()).toHaveLength(4);
  });

  test('counts only the new plan, not finished work', () => {
    const course = addCourse('cs', ['A', 'B']);
    setPrefs();
    rebuildPlan(TODAY);
    completeConcept(conceptIdsOf(course)[0], TODAY);

    expect(rebuildPlan(TODAY).taskCount).toBe(1);
  });

  test('still returns finished work when everything is finished', () => {
    const course = addCourse('cs', ['A']);
    setPrefs();
    rebuildPlan(TODAY);
    completeConcept(conceptIdsOf(course)[0], TODAY);

    const result = rebuildPlan(TODAY);

    expect(result).toMatchObject({ taskCount: 0, daysCount: 0 });
    expect(Object.values(getSchedule()).flat()).toHaveLength(1);
  });

  test('a failed rebuild leaves the old plan', () => {
    addCourse('cs', ['A', 'B']);
    setPrefs();
    rebuildPlan(TODAY);
    const before = getPlan();
    expect(before).toHaveLength(2);

    setPrefs({ availableDays: [] });

    expect(() => rebuildPlan(TODAY)).toThrow(RequestError);
    expect(() => rebuildPlan(TODAY)).toThrow('Choose at least one study day.');
    expect(getPlan()).toEqual(before);
  });

  test('throws the setup message when there are no preferences', () => {
    addCourse('cs', ['A']);
    expect(() => rebuildPlan(TODAY)).toThrow('No preferences found. Complete setup first.');
  });

  test('throws the upload message when there are no courses', () => {
    setPrefs();
    expect(() => rebuildPlan(TODAY)).toThrow('No courses found. Upload a syllabus first.');
  });
});

describe('getWarnings', () => {
  test('is empty without preferences or without courses', () => {
    expect(getWarnings(TODAY)).toEqual({ assessments: [], fix: null });
    addCourse('cs', ['A']);
    expect(getWarnings(TODAY)).toEqual({ assessments: [], fix: null });
  });

  test('names assessments the saved plan cannot cover and suggests a fix', () => {
    addCourse('cs', ['A', 'B', 'C', 'D'], [
      { type: 'exam', date: '2026-07-07', description: 'Midterm' },
    ]);
    // 4 concepts x 60 min cannot fit in one study day of 1 hour.
    setPrefs({ availableDays: ['Monday'], dailyHours: 1 });
    rebuildPlan(TODAY);

    const { assessments, fix } = getWarnings(TODAY);

    expect(assessments).toEqual([
      {
        courseId: 'cs',
        courseName: 'Course cs',
        type: 'exam',
        date: '2026-07-07',
        description: 'Midterm',
        conceptCount: 3,
      },
    ]);
    expect(fix).toEqual({ action: 'increase_hours', dailyHours: 4 });
  });

  test('returns a null fix when nothing is missed', () => {
    addCourse('cs', ['A'], [{ type: 'exam', date: '2026-08-01', description: '' }]);
    setPrefs();
    rebuildPlan(TODAY);

    expect(getWarnings(TODAY)).toEqual({ assessments: [], fix: null });
  });
});
