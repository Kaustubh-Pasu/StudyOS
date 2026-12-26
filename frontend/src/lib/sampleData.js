// A made-up semester, so StudyOS can be explored without a syllabus or an AI key. Its dates
// are counted from today, which keeps it in the middle of the semester whenever it's opened.
import { requestJSON, sendJSON } from './api';
import { shiftDate, weekdayShort } from './dashboard';
import { localToday } from './today';

const ID_PREFIX = 'sample-';
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAILY_HOURS = 4;

// A module is [name, topics, assessments]. A topic is [name, difficulty] and an assessment
// is [type, days from today, description]. The first `finished` topics are done.
const COURSES = [
  {
    id: 'cs-2114',
    name: 'CS 2114: Data Structures',
    finished: 11,
    modules: [
      ['Lists and arrays', [['Array lists', 2], ['Linked lists', 3], ['Iterators', 2], ['Big-O analysis', 3]],
        [['quiz', -19, 'Quiz 1']]],
      ['Stacks and queues', [['Stacks', 2], ['Queues', 2], ['Circular buffers', 3]], [['midterm', 5, 'Midterm']]],
      ['Recursion', [['Base cases', 2], ['Recursive lists', 3], ['Call stack', 3], ['Memoization', 4], ['Backtracking', 4]],
        [['midterm', 5, 'Midterm']]],
      ['Trees', [['Binary trees', 3], ['Tree traversals', 3], ['Binary search trees', 4], ['Balancing', 5]],
        [['assignment', 23, 'Project 3'], ['final', 61, 'Final exam']]],
      ['Hashing and sorting', [['Hash tables', 4], ['Collisions', 4], ['Merge sort', 3], ['Quicksort', 4]],
        [['final', 61, 'Final exam']]],
    ],
  },
  {
    id: 'math-1225',
    name: 'MATH 1225: Calculus I',
    finished: 9,
    modules: [
      ['Limits', [['Limit laws', 2], ['One-sided limits', 2], ['Continuity', 3], ['Limits at infinity', 3]],
        [['exam', -12, 'Test 1']]],
      ['Derivatives', [['Definition of the derivative', 3], ['Power rule', 1], ['Product and quotient rules', 3],
        ['Chain rule', 4], ['Implicit differentiation', 4]], [['exam', 12, 'Test 2']]],
      ['Using derivatives', [['Related rates', 5], ['Optimization', 5], ['Curve sketching', 3], ['Linear approximation', 2]],
        [['exam', 37, 'Test 3'], ['final', 64, 'Final exam']]],
      ['Integrals', [['Antiderivatives', 3], ['Riemann sums', 3], ['Fundamental theorem', 4], ['Substitution', 4]],
        [['final', 64, 'Final exam']]],
    ],
  },
  {
    id: 'chem-1035',
    name: 'CHEM 1035: General Chemistry',
    finished: 8,
    modules: [
      ['Atoms and moles', [['Atomic structure', 2], ['Isotopes', 1], ['Moles and molar mass', 2], ['Balancing equations', 3]],
        [['quiz', -8, 'Quiz 2']]],
      ['Reactions', [['Limiting reactants', 4], ['Solution concentration', 3], ['Acids and bases', 3], ['Redox reactions', 4]],
        [['exam', 17, 'Exam 2']]],
      ['Bonding', [['Electronegativity', 2], ['Lewis structures', 3], ['Molecular shapes', 4], ['Hybridization', 4]],
        [['exam', 17, 'Exam 2'], ['final', 58, 'Final exam']]],
      ['Energy', [['Enthalpy', 3], ['Calorimetry', 4], ["Hess's law", 4]], [['final', 58, 'Final exam']]],
    ],
  },
  {
    id: 'psyc-1004',
    name: 'PSYC 1004: Intro to Psychology',
    finished: 5,
    modules: [
      ['Research and the brain', [['Research methods', 2], ['Neurons', 3], ['Brain regions', 3]], [['quiz', -5, 'Quiz 1']]],
      ['Learning and memory', [['Classical conditioning', 2], ['Operant conditioning', 2], ['Working memory', 2],
        ['Forgetting', 1]], [['exam', 26, 'Exam 1']]],
      ['Development', [['Attachment', 2], ["Piaget's stages", 2], ['Adolescence', 1]], [['assignment', 44, 'Reflection paper']]],
    ],
  },
];

export const isSampleCourse = (id) => id.startsWith(ID_PREFIX);

// Saturday, or Sunday when the sample is opened on a Saturday: today always has work.
const freeDay = (today) => (weekdayShort(today) === 'Sat' ? 'Sunday' : 'Saturday');

// Study days up to today, latest first.
function* pastStudyDays(today) {
  const free = freeDay(today).slice(0, 3);
  for (let i = 0; ; i += 1) {
    const day = shiftDate(today, -i);
    if (weekdayShort(day) !== free) yield day;
  }
}

// Spreads finished topics over the last weeks: one today, then two or three a day.
function finishedDays(count, today) {
  const slots = [];
  for (const day of pastStudyDays(today)) {
    const perDay = day === today ? 1 : 2 + (Number(day.slice(8)) % 2);
    for (let position = 0; position < perDay; position += 1) slots.push({ day, position });
    if (slots.length >= count) return slots.slice(0, count).reverse();
  }
  return slots;
}

// The sample as an export file (docs/API.md). The unfinished topics have no day yet.
export function buildSampleExport(today) {
  // Takes turns between the courses, as a real plan would.
  const order = COURSES.flatMap(({ id, finished }) =>
    Array.from({ length: finished }, (_, i) => ({ id, i, turn: (i + 1) / finished }))
  ).sort((a, b) => a.turn - b.turn);
  const days = finishedDays(order.length, today);
  const finishedOn = new Map(order.map(({ id, i }, n) => [`${id} ${i}`, days[n]]));
  const createdAt = `${shiftDate(today, -28)}T12:00:00.000Z`;

  return {
    app: 'studyos',
    formatVersion: 1,
    exportedAt: `${today}T12:00:00.000Z`,
    preferences: { availableDays: WEEKDAYS.filter((day) => day !== freeDay(today)), dailyHours: DAILY_HOURS },
    courses: COURSES.map(({ id, name, modules }) => {
      let topic = -1;
      return {
        id: `${ID_PREFIX}${id}`,
        name,
        mode: 'on-pace',
        createdAt,
        confirmedAt: createdAt,
        files: [{ name: `${id}-syllabus.pdf`, addedAt: createdAt }],
        modules: modules.map(([moduleName, topics, assessments]) => ({
          name: moduleName,
          assessments: assessments.map(([type, days, description]) => ({
            type,
            date: shiftDate(today, days),
            description,
          })),
          concepts: topics.map(([topicName, difficulty]) => {
            topic += 1;
            const done = finishedOn.get(`${id} ${topic}`);
            if (!done) return { name: topicName, difficulty };
            const { day, position } = done;
            return { name: topicName, difficulty, finished: { plannedOn: day, position, finishedOn: day } };
          }),
        })),
      };
    }),
  };
}

const LOAD_FAILED = 'Failed to load the sample.';
const REMOVE_FAILED = 'Failed to remove the sample.';

const storedCourses = (failed) => requestJSON(`/courses?today=${localToday()}`, undefined, failed);

const replaceEverything = (file, failed) =>
  sendJSON('/data/import', 'POST', { mode: 'replace', file, today: localToday() }, failed);

// Importing it replaces everything, so it is only for a StudyOS without courses.
export async function loadSample() {
  if ((await storedCourses(LOAD_FAILED)).length > 0) {
    throw new Error('You already have courses, so the sample was not loaded.');
  }
  await replaceEverything(buildSampleExport(localToday()), LOAD_FAILED);
  await sendJSON('/schedule/generate', 'POST', { today: localToday() }, LOAD_FAILED);
}

// The student's own courses are kept. Without any, the sample's study hours go too, so that
// they don't pass for the student's.
export async function removeSample() {
  const courses = await storedCourses(REMOVE_FAILED);
  if (courses.every(({ id }) => isSampleCourse(id))) {
    await replaceEverything({ app: 'studyos', formatVersion: 1, courses: [] }, REMOVE_FAILED);
    return;
  }
  for (const { id } of courses.filter((course) => isSampleCourse(course.id))) {
    const path = `/courses/${encodeURIComponent(id)}?today=${localToday()}`;
    await requestJSON(path, { method: 'DELETE' }, REMOVE_FAILED);
  }
}
