import { describe, it, expect } from 'vitest';
import { parseBackup } from '../../../backend/src/services/backupFile';
import { weekdayShort } from './dashboard';
import { buildSampleExport, isSampleCourse } from './sampleData';

const DAYS = ['2026-12-25', '2026-12-26', '2026-12-27', '2027-03-01'];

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
});
