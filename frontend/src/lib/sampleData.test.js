import { describe, it, expect, vi, afterEach } from 'vitest';
import { parseBackup } from '../../../backend/src/services/backupFile';
import { daysUntil, shiftDate, weekdayShort } from './dashboard';
import { TOPIC_STUDY } from './sampleContent';
import { localToday } from './today';
import { buildSampleExport, isSampleCourse, loadSample, removeSample } from './sampleData';

// Every weekday, and the first day of March.
const DAYS = [...Array.from({ length: 7 }, (_, i) => shiftDate('2026-12-25', i)), '2027-03-01'];

const topicsOf = (course) => course.modules.flatMap((module) => module.concepts);
const allTopics = ({ courses }) => courses.flatMap(topicsOf);
const allSessions = ({ courses }) => courses.flatMap((course) => course.sessions);

function finishedTopics({ courses }) {
  return courses
    .flatMap((course) => course.modules.flatMap((module) => module.concepts))
    .filter((concept) => concept.finished)
    .map((concept) => concept.finished);
}

describe.each(DAYS)('the sample opened on %s', (today) => {
  const sample = buildSampleExport(today);

  it('is an export file that the server accepts', () => {
    expect(() => parseBackup(sample)).not.toThrow();
  });

  it('has work finished up to today, only on study days', () => {
    const days = finishedTopics(sample).map(({ finishedOn }) => finishedOn);
    expect(days.toSorted().at(-1)).toBe(today);
    const studyDays = sample.preferences.availableDays.map((day) => day.slice(0, 3));
    for (const day of days) expect(studyDays).toContain(weekdayShort(day));
  });

  it('never puts two topics in one place', () => {
    const places = finishedTopics(sample).map(({ plannedOn, position }) => `${plannedOn} ${position}`);
    expect(new Set(places).size).toBe(places.length);
  });

  it('has recognizable courses', () => {
    expect(sample.courses.every(({ id }) => isSampleCourse(id))).toBe(true);
    expect(isSampleCourse('3f2b6c1e-0000-4000-8000-000000000000')).toBe(false);
  });

  it('loses nothing when the server reads it', () => {
    const { courses, todos } = parseBackup(sample);
    expect({ courses, todos }).toEqual({ courses: sample.courses, todos: sample.todos });
  });

  it('has four weeks of study time, on the days its topics were finished', () => {
    const days = allSessions(sample).map((session) => session.studiedOn).toSorted();
    expect(days.at(-1)).toBe(today);
    expect(daysUntil(today, days[0])).toBeGreaterThanOrEqual(21);
    expect(daysUntil(today, days[0])).toBeLessThan(28);

    for (const course of sample.courses) {
      for (const { topic, studiedOn, startedAt } of course.sessions) {
        expect(new Date(`${studiedOn}T00:00:00`).getTime()).toBeLessThan(Date.parse(startedAt));
        if (topic) {
          const { finished } = course.modules[topic[0]].concepts[topic[1]];
          expect(finished.finishedOn).toBe(studiedOn);
        }
      }
    }
  });

  it('never studies two things at once', () => {
    const sessions = allSessions(sample).toSorted((a, b) => a.startedAt.localeCompare(b.startedAt));
    sessions.slice(1).forEach((session, i) => {
      const previousEnd = Date.parse(sessions[i].startedAt) + sessions[i].seconds * 1000;
      expect(Date.parse(session.startedAt)).toBeGreaterThanOrEqual(previousEnd);
    });
  });

  it('has recall cards for finished topics only, with a few due today and none late', () => {
    for (const { finished, cards = [] } of allTopics(sample)) {
      expect(cards.filter(({ kind }) => kind === 'topic')).toHaveLength(finished ? 1 : 0);
    }
    const cards = allTopics(sample).flatMap((topic) => topic.cards ?? []);
    const due = cards.filter(({ dueOn }) => dueOn === today);
    expect(due.length).toBeGreaterThanOrEqual(2);
    expect(due.length).toBeLessThanOrEqual(15);
    expect(cards.every(({ dueOn }) => dueOn >= today)).toBe(true);
    expect(cards.some(({ lapses }) => lapses > 0)).toBe(true);
  });

  it('has to-dos that are late, for today, without a day and done', () => {
    const open = sample.todos.filter(({ doneOn }) => doneOn === null);
    expect(open.some(({ dueOn }) => dueOn !== null && dueOn < today)).toBe(true);
    expect(open.some(({ dueOn }) => dueOn === today)).toBe(true);
    expect(open.some(({ dueOn }) => dueOn === null)).toBe(true);
    expect(sample.todos.some(({ doneOn }) => doneOn !== null)).toBe(true);
  });
});

it('does not treat a real course whose id only starts with sample- as the sample', () => {
  expect(isSampleCourse('sample-biology-lxk2a1')).toBe(false);
  expect(isSampleCourse('sample-cs')).toBe(false);
});

it('gives every course grades whose weights add up to 100', () => {
  for (const { grades } of buildSampleExport('2026-12-29').courses) {
    expect(grades.items.reduce((sum, { weight }) => sum + weight, 0)).toBe(100);
  }
});

it('puts all its notes, guides and cards on topics that exist', () => {
  const names = allTopics(buildSampleExport('2026-12-29')).map(({ name }) => name);
  expect(names).toEqual(expect.arrayContaining(Object.keys(TOPIC_STUDY)));
});

describe('loading and removing', () => {
  afterEach(() => vi.unstubAllGlobals());

  const OWN_TODO = {
    id: 'own-1', title: 'Call home', dueOn: null, dueTime: null, courseId: null, doneOn: null, createdAt: '2026-12-01',
  };
  const OWN_SESSION = { startedAt: '2026-12-01T10:00:00.000Z', studiedOn: '2026-12-01', seconds: 600 };
  const SAMPLE_COURSE = { id: 'sample-cs-2114' };

  // Stubs the server and returns the changes it was sent, as [method, path, body].
  function stubServer({ courses, todos, sessions, failOn }) {
    const changes = [];
    vi.stubGlobal('fetch', async (url, { method = 'GET', body } = {}) => {
      const path = new URL(url).pathname;
      if (method !== 'GET') changes.push([method, path, body && JSON.parse(body)]);
      if (path === failOn) return { ok: false, status: 500, json: async () => ({ error: 'It broke.' }) };
      const answers = { '/courses': courses, '/data/export': { todos, sessions } };
      return { ok: true, json: async () => answers[path] ?? {} };
    });
    return changes;
  }

  it('loads beside the to-dos and study time that are there', async () => {
    const changes = stubServer({ courses: [], todos: [OWN_TODO], sessions: [OWN_SESSION] });
    await loadSample();

    expect(changes.map(([, path]) => path)).toEqual(['/data/import', '/schedule/generate']);
    const { mode, file } = changes[0][2];
    expect(mode).toBe('replace');
    expect(file.sessions).toEqual([OWN_SESSION]);
    expect(file.todos).toEqual([OWN_TODO, ...buildSampleExport(localToday()).todos]);
    expect(() => parseBackup(file)).not.toThrow();
  });

  it('does not load over courses', async () => {
    const changes = stubServer({ courses: [{ id: 'bio' }] });
    await expect(loadSample()).rejects.toThrow('You already have courses');
    expect(changes).toEqual([]);
  });

  it('keeps the sample when the plan cannot be made, and a retry only plans it', async () => {
    const first = stubServer({
      courses: [],
      todos: [],
      sessions: [],
      failOn: '/schedule/generate',
    });
    await expect(loadSample()).rejects.toThrow('The sample is loaded, but the study plan still has to be made.');
    expect(first.map(([, path]) => path)).toEqual(['/data/import', '/schedule/generate']);

    const retry = stubServer({
      courses: [SAMPLE_COURSE],
      todos: [],
      sessions: [],
    });
    await loadSample();
    expect(retry.map(([, path]) => path)).toEqual(['/schedule/generate']);
  });

  it('leaves only what the student added when there are no other courses', async () => {
    const { todos } = buildSampleExport(localToday());
    const onSample = { ...OWN_TODO, id: 'own-2', courseId: 'sample-cs-2114' };
    const changes = stubServer({
      courses: [SAMPLE_COURSE],
      todos: [...todos, OWN_TODO, onSample],
      sessions: [OWN_SESSION],
    });
    await removeSample();

    const { file } = changes[0][2];
    expect(file).toEqual({
      app: 'studyos',
      formatVersion: 1,
      courses: [],
      todos: [OWN_TODO, { ...onSample, courseId: null }],
      sessions: [OWN_SESSION],
    });
    expect(() => parseBackup(file)).not.toThrow();
  });

  it('removes its to-dos one by one, before its courses, beside other courses', async () => {
    const changes = stubServer({
      courses: [SAMPLE_COURSE, { id: 'bio' }],
      todos: [{ ...OWN_TODO, id: 'sample-todo-1' }, OWN_TODO],
    });
    await removeSample();
    expect(changes.map(([method, path]) => `${method} ${path}`)).toEqual([
      'DELETE /todos/sample-todo-1',
      'DELETE /courses/sample-cs-2114',
    ]);
  });

  it('keeps the courses when a to-do cannot be removed, so it can be tried again', async () => {
    const changes = stubServer({
      courses: [SAMPLE_COURSE, { id: 'bio' }],
      todos: [{ ...OWN_TODO, id: 'sample-todo-1' }],
      failOn: '/todos/sample-todo-1',
    });
    await expect(removeSample()).rejects.toThrow('It broke.');
    expect(changes).toHaveLength(1);
  });
});
