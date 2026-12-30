// A made-up semester, so StudyOS can be explored without a syllabus or an AI key. Its dates
// are counted from today, which keeps it in the middle of the semester whenever it's opened.
import { requestJSON, sendJSON } from './api';
import { shiftDate, weekdayShort } from './dashboard';
import { forgetGradeDrafts } from './gradeDrafts';
import { FIRST_RATINGS, GRADES, TODOS, TOPIC_STUDY } from './sampleContent';
import { localToday } from './today';

const ID_PREFIX = 'sample-';
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAILY_HOURS = 4;
const MINUTES_PER_DIFFICULTY = 30; // what the server plans for a topic

// How many topics were finished on each study day, today first. It adds up to the finished
// topics of all courses and covers four weeks, with one day missed.
const FINISHED_PER_DAY = [1, 2, 1, 2, 2, 1, 2, 1, 2, 1, 2, 0, 1, 2, 1, 2, 2, 1, 2, 1, 2, 1, 1];

// Time spent on a topic compared with the plan: a little over it, most of the time.
const PACES = [1.12, 0.88, 1.27, 1.04, 1.38, 0.93, 1.19];
const START_TIMES = ['16:05', '19:20']; // of the first and second topic of a day
const EARLY_START = '07:10'; // today's, so that it isn't still to come
const LONG_TOPIC_MINUTES = 90; // studied in two parts
const FIRST_PART_SECONDS = 50 * 60;
const BREAK_SECONDS = 15 * 60;

// Time for a whole course, before a quiz: [course, days from today, minutes].
const REVISION = [['chem-1035', -9, 45], ['psyc-1004', -6, 35]];

// A module is [name, topics, assessments]. A topic is [name, difficulty] and an assessment
// is [type, days from today, description]. The first `finished` topics are done.
const COURSES = [
  {
    id: 'cs-2114',
    name: 'CS 2114: Data Structures',
    finished: 11,
    modules: [
      ['Lists and arrays', [['Array lists', 2], ['Linked lists', 3], ['Iterators', 2], ['Big-O analysis', 3]],
        [['quiz', -16, 'Quiz 1']]],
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

const SAMPLE_COURSE_IDS = new Set(COURSES.map(({ id }) => `${ID_PREFIX}${id}`));
export const isSampleCourse = (id) => SAMPLE_COURSE_IDS.has(id);
const isSampleTodo = ({ id }) => id.startsWith(ID_PREFIX);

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

// The day and the place in it of every finished topic, earliest first.
function finishedDays(today) {
  const days = pastStudyDays(today);
  return FINISHED_PER_DAY.flatMap((count) => {
    const day = days.next().value;
    return Array.from({ length: count }, (_, position) => ({ day, position })).reverse();
  }).reverse();
}

// ── study time ───────────────────────────────────────────────────────────────

function secondsAfter(startedAt, seconds) {
  return new Date(Date.parse(startedAt) + seconds * 1000).toISOString();
}

const localTime = (day, time) => new Date(`${day}T${time}:00`).toISOString();

// `n` counts the finished topics, to vary the time each took.
function topicSessions({ difficulty, topic, day, position, today, n }) {
  const minutes = difficulty * MINUTES_PER_DIFFICULTY;
  const seconds = Math.round(minutes * 60 * PACES[n % PACES.length]);
  const startedAt = localTime(day, day === today ? EARLY_START : START_TIMES[position]);
  const session = { startedAt, studiedOn: day, seconds, topic };
  if (minutes < LONG_TOPIC_MINUTES) return [session];
  return [
    { ...session, seconds: FIRST_PART_SECONDS },
    {
      ...session,
      startedAt: secondsAfter(startedAt, FIRST_PART_SECONDS + BREAK_SECONDS),
      seconds: seconds - FIRST_PART_SECONDS,
    },
  ];
}

function revisionSessions(courseId, today) {
  return REVISION.filter(([id]) => id === courseId).map(([, days, minutes]) => {
    const day = shiftDate(today, days);
    return { startedAt: localTime(day, '13:30'), studiedOn: day, seconds: minutes * 60, topic: null };
  });
}

// ── recall ───────────────────────────────────────────────────────────────────

// The same steps as the server's (services/recall.js), so the intervals look right.
function reviewCard({ intervalDays, ease, reps, lapses }, rating) {
  if (rating === 'again') return { intervalDays: 1, ease: Math.max(1.3, ease - 0.2), reps: 0, lapses: lapses + 1 };
  const next = { good: [1, 3][reps] ?? intervalDays * ease, hard: intervalDays * 1.2, easy: intervalDays * ease * 1.3 };
  return { intervalDays: Math.max(1, Math.round(next[rating])), ease, reps: reps + 1, lapses };
}

// A card made when its topic was finished and reviewed on every day it was due since then.
// What is due today is left for the student.
function recallCard({ kind, front, back, finishedOn, firstRatings = [], today }) {
  let state = { intervalDays: 0, ease: 2.5, reps: 0, lapses: 0 };
  let dueOn = shiftDate(finishedOn, 1);
  const reviews = [];
  while (dueOn < today) {
    const rating = firstRatings[reviews.length] ?? 'good';
    state = reviewCard(state, rating);
    reviews.push({ reviewedOn: dueOn, rating });
    dueOn = shiftDate(dueOn, state.intervalDays);
  }
  return { kind, front, back, createdOn: finishedOn, dueOn, ...state, reviews };
}

function topicCards(name, finishedOn, today) {
  const questions = TOPIC_STUDY[name]?.cards ?? [];
  return [
    recallCard({
      kind: 'topic',
      front: `Explain "${name}" from memory.`,
      back: '',
      finishedOn,
      firstRatings: FIRST_RATINGS[name],
      today,
    }),
    ...questions.map(([front, back]) => recallCard({ kind: 'card', front, back, finishedOn, today })),
  ];
}

// ── the export file ──────────────────────────────────────────────────────────

function buildTodos(today) {
  const dayOrNull = (days) => (days === null ? null : shiftDate(today, days));
  return TODOS.map(([title, courseId, dueIn, dueTime, doneIn], i) => ({
    id: `${ID_PREFIX}todo-${i + 1}`,
    title,
    dueOn: dayOrNull(dueIn),
    dueTime,
    courseId: courseId && `${ID_PREFIX}${courseId}`,
    doneOn: dayOrNull(doneIn),
    createdAt: `${shiftDate(today, -6)}T12:00:00.000Z`,
  }));
}

function buildGrades({ target, items }) {
  return { target, items: items.map(([name, weight, score, maxScore]) => ({ name, weight, score, maxScore })) };
}

// Which place in the plan each finished topic had: a Map from "course topic" to
// { day, position, n }. Takes turns between the courses, as a real plan would.
function placeFinished(today) {
  const days = finishedDays(today);
  return new Map(
    COURSES.flatMap(({ id, finished }) =>
      Array.from({ length: finished }, (_, i) => ({ id, i, turn: (i + 1) / finished }))
    )
      .sort((a, b) => a.turn - b.turn)
      .map(({ id, i }, n) => [`${id} ${i}`, { ...days[n], n }])
  );
}

function buildConcept([name, difficulty], place, today) {
  const { notes, guide } = TOPIC_STUDY[name] ?? {};
  const concept = { name, difficulty, notes, guide };
  if (!place) return concept;
  const { day, position } = place;
  return {
    ...concept,
    finished: { plannedOn: day, position, finishedOn: day },
    cards: topicCards(name, day, today),
  };
}

function buildCourse({ id, name, modules }, places, today) {
  const createdAt = `${shiftDate(today, -28)}T12:00:00.000Z`;
  const sessions = revisionSessions(id, today);
  let count = -1;
  return {
    id: `${ID_PREFIX}${id}`,
    name,
    mode: 'on-pace',
    createdAt,
    confirmedAt: createdAt,
    files: [{ name: `${id}-syllabus.pdf`, addedAt: createdAt }],
    modules: modules.map(([moduleName, topics, assessments], m) => ({
      name: moduleName,
      assessments: assessments.map(([type, days, description]) => ({
        type,
        date: shiftDate(today, days),
        description,
      })),
      concepts: topics.map((topic, t) => {
        count += 1;
        const place = places.get(`${id} ${count}`);
        if (place) sessions.push(...topicSessions({ difficulty: topic[1], topic: [m, t], ...place, today }));
        return buildConcept(topic, place, today);
      }),
    })),
    grades: buildGrades(GRADES[id]),
    sessions,
  };
}

// The sample as an export file (docs/API.md). The unfinished topics have no day yet.
export function buildSampleExport(today) {
  const places = placeFinished(today);
  return {
    app: 'studyos',
    formatVersion: 1,
    exportedAt: `${today}T12:00:00.000Z`,
    preferences: { availableDays: WEEKDAYS.filter((day) => day !== freeDay(today)), dailyHours: DAILY_HOURS },
    courses: COURSES.map((course) => buildCourse(course, places, today)),
    todos: buildTodos(today),
  };
}

// ── loading and removing it ──────────────────────────────────────────────────

const LOAD_FAILED = 'Failed to load the sample.';
const REMOVE_FAILED = 'Failed to remove the sample.';
const PLAN_STILL_NEEDED = 'The sample is loaded, but the study plan still has to be made.';

const storedCourses = (failed) => requestJSON(`/courses?today=${localToday()}`, undefined, failed);

async function replaceEverything(file, failed) {
  await sendJSON('/data/import', 'POST', { mode: 'replace', file, today: localToday() }, failed);
  forgetGradeDrafts();
}

// To-dos and study time can exist without a course, so a student can have some of their own
// before the sample is loaded or while it is there.
async function storedStudy(failed) {
  const { todos = [], sessions = [] } = await requestJSON('/data/export', undefined, failed);
  return { todos, sessions };
}

async function generateSamplePlan() {
  try {
    await sendJSON('/schedule/generate', 'POST', { today: localToday() }, PLAN_STILL_NEEDED);
  } catch {
    throw new Error(PLAN_STILL_NEEDED);
  }
}

// Importing it replaces everything, so it is only for a StudyOS without courses. To-dos and
// study time that are there already are kept. If the sample is already there and the plan
// is not, a retry only makes the plan.
export async function loadSample() {
  const courses = await storedCourses(LOAD_FAILED);
  if (courses.length > 0) {
    if (courses.every(({ id }) => isSampleCourse(id))) {
      await generateSamplePlan();
      return;
    }
    throw new Error('You already have courses, so the sample was not loaded.');
  }
  const own = await storedStudy(LOAD_FAILED);
  const sample = buildSampleExport(localToday());
  const todos = [...own.todos.filter((todo) => !isSampleTodo(todo)), ...sample.todos];
  await replaceEverything({ ...sample, todos, sessions: own.sessions }, LOAD_FAILED);
  await generateSamplePlan();
}

// What the student added is kept: courses, to-dos and study time without a course. Without
// any courses, the sample's study hours go too, so that they don't pass for the student's.
export async function removeSample() {
  const courses = await storedCourses(REMOVE_FAILED);
  const { todos, sessions } = await storedStudy(REMOVE_FAILED);
  if (courses.every(({ id }) => isSampleCourse(id))) {
    const ownTodos = todos.filter((todo) => !isSampleTodo(todo)).map((todo) => ({ ...todo, courseId: null }));
    const kept = {
      ...(ownTodos.length > 0 && { todos: ownTodos }),
      ...(sessions.length > 0 && { sessions }),
    };
    await replaceEverything({ app: 'studyos', formatVersion: 1, courses: [], ...kept }, REMOVE_FAILED);
    return;
  }
  // Before the courses: to-dos stay when their course is deleted.
  for (const { id } of todos.filter(isSampleTodo)) {
    await requestJSON(`/todos/${encodeURIComponent(id)}`, { method: 'DELETE' }, REMOVE_FAILED);
  }
  for (const { id } of courses.filter((course) => isSampleCourse(course.id))) {
    const path = `/courses/${encodeURIComponent(id)}?today=${localToday()}`;
    await requestJSON(path, { method: 'DELETE' }, REMOVE_FAILED);
  }
}
