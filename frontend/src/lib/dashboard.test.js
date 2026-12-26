import { describe, it, expect } from 'vitest';
import {
  toDateStr,
  isRealDate,
  daysUntil,
  upcomingAssessments,
  computeStreak,
  perCourseProgress,
  dayLabel,
  shortDate,
  dateWithYear,
  countOverdue,
  dailyLoad,
  nextStudyDay,
  semesterSpan,
  shiftDate,
  weekdayShort,
} from './dashboard';

describe('toDateStr', () => {
  it('formats local Y-M-D, zero-padded', () => {
    expect(toDateStr(new Date(2026, 6, 6))).toBe('2026-07-06');
    expect(toDateStr(new Date(2026, 0, 3))).toBe('2026-01-03');
  });
});

describe('daysUntil', () => {
  it('counts whole days in each direction', () => {
    expect(daysUntil('2026-07-10', '2026-07-06')).toBe(4);
    expect(daysUntil('2026-07-06', '2026-07-06')).toBe(0);
    expect(daysUntil('2026-07-05', '2026-07-06')).toBe(-1);
  });
});

describe('isRealDate', () => {
  it.each(['2026-07-10', '2028-02-29'])('accepts %s', (date) => {
    expect(isRealDate(date)).toBe(true);
  });

  it.each(['TBD', '', null, undefined, '2026-02-30', '2026-13-01', '2026-7-1', 'Week 5'])(
    'refuses %s',
    (date) => {
      expect(isRealDate(date)).toBe(false);
    }
  );
});

describe('upcomingAssessments', () => {
  const course = (name, ...dates) => ({
    id: name,
    name,
    assessments: dates.map((date) => ({ type: 'exam', date, description: '' })),
  });

  it('lists only real dates, soonest first, with the days left', () => {
    const courses = [
      course('Undated', 'TBD'),
      course('Later', '2026-07-20', '2026-07-01'),
      course('Impossible', '2026-02-30'),
      course('None'),
      course('Sooner', '2026-07-10'),
    ];
    expect(upcomingAssessments(courses, '2026-07-06')).toEqual([
      { course: 'Sooner', courseId: 'Sooner', type: 'exam', date: '2026-07-10', description: '', days: 4 },
      { course: 'Later', courseId: 'Later', type: 'exam', date: '2026-07-20', description: '', days: 14 },
    ]);
  });
});

describe('computeStreak', () => {
  const done = (id) => ({ id, courseId: 'c', conceptName: id, completed: true });
  const undone = (id) => ({ id, courseId: 'c', conceptName: id, completed: false });

  it('counts consecutive fully-completed days before today (today itself ignored)', () => {
    const schedule = {
      '2026-07-03': [done('a')],
      '2026-07-04': [done('b')],
      '2026-07-05': [done('c')],
      '2026-07-06': [undone('d')],
    };
    expect(computeStreak(schedule, '2026-07-06')).toBe(3);
  });

  it('stops at the first prior day with an incomplete task', () => {
    const schedule = {
      '2026-07-04': [done('a')],
      '2026-07-05': [done('b'), undone('c')],
    };
    expect(computeStreak(schedule, '2026-07-06')).toBe(0);
  });

  it('skips no-task days (gaps) without breaking the streak', () => {
    const schedule = {
      '2026-07-01': [done('a')],
      '2026-07-04': [done('b')],
    };
    // back from 07-04: done(+1); 07-03/07-02 have no tasks (skip); 07-01 done(+1) => 2
    expect(computeStreak(schedule, '2026-07-05')).toBe(2);
  });

  it('returns 0 for an empty schedule', () => {
    expect(computeStreak({}, '2026-07-06')).toBe(0);
  });
});

describe('perCourseProgress', () => {
  it('counts distinct completed concepts over conceptCount', () => {
    const schedule = {
      '2026-07-01': [
        { id: 'a', courseId: 'cs', conceptName: 'Arrays', completed: true },
        { id: 'a', courseId: 'cs', conceptName: 'Arrays', completed: true }, // duplicate -> once
      ],
      '2026-07-02': [
        { id: 'b', courseId: 'cs', conceptName: 'Trees', completed: true },
        { id: 'c', courseId: 'cs', conceptName: 'Hashing', completed: false },
      ],
    };
    const [p] = perCourseProgress(schedule, [{ id: 'cs', name: 'CS', conceptCount: 8 }]);
    expect(p).toMatchObject({ done: 2, total: 8, pct: 25 });
  });

  it('counts two topics with the same name separately', () => {
    const review = (id) => ({ id, courseId: 'cs', conceptName: 'Review', completed: true });
    const schedule = { '2026-07-01': [review('a')], '2026-07-02': [review('b')] };
    const [p] = perCourseProgress(schedule, [{ id: 'cs', name: 'CS', conceptCount: 2 }]);
    expect(p).toMatchObject({ done: 2, total: 2, pct: 100 });
  });

  it('guards division when conceptCount is 0 (no NaN)', () => {
    const [p] = perCourseProgress({}, [{ id: 'x', name: 'X', conceptCount: 0 }]);
    expect(p.pct).toBe(0);
    expect(Number.isNaN(p.pct)).toBe(false);
  });
});

describe('dayLabel', () => {
  it('labels today / tomorrow / future, with an inline variant', () => {
    expect(dayLabel(0)).toBe('Today');
    expect(dayLabel(-2)).toBe('Today');
    expect(dayLabel(1)).toBe('Tomorrow');
    expect(dayLabel(4)).toBe('In 4d');
    expect(dayLabel(4, { capitalize: false })).toBe('in 4d');
    expect(dayLabel(1, { capitalize: false })).toBe('tomorrow');
  });
});

describe('dateWithYear', () => {
  it('leaves the current year out', () => {
    expect(dateWithYear('2026-07-08', '2026-12-13')).toBe('Jul 8');
    expect(dateWithYear('2027-05-08', '2026-12-13')).toBe('May 8, 2027');
  });
});

describe('shortDate', () => {
  it('formats a short month + day', () => {
    expect(shortDate('2026-07-08')).toBe('Jul 8');
    expect(shortDate('2026-12-25')).toBe('Dec 25');
  });
});

describe('shiftDate', () => {
  it('counts days across months and years', () => {
    expect(shiftDate('2026-12-30', 3)).toBe('2027-01-02');
    expect(shiftDate('2028-03-01', -1)).toBe('2028-02-29');
  });
});

describe('weekdayShort', () => {
  it('names the day of the local date', () => {
    expect(weekdayShort('2026-07-08')).toBe('Wed');
  });
});

describe('nextStudyDay', () => {
  const plan = { '2026-07-09': ['later'], '2026-07-06': ['today'], '2026-07-07': [], '2026-07-08': ['next'] };

  it('is the first later day with work', () => {
    expect(nextStudyDay(plan, '2026-07-06')).toEqual({ date: '2026-07-08', tasks: ['next'] });
    expect(nextStudyDay(plan, '2026-07-09')).toBeNull();
  });
});

describe('countOverdue', () => {
  it('counts only unfinished work before today', () => {
    const plan = {
      '2026-07-04': [{ completed: true }, { completed: false }],
      '2026-07-05': [{ completed: false }],
      '2026-07-06': [{ completed: false }],
    };
    expect(countOverdue(plan, '2026-07-06')).toBe(2);
  });
});

describe('dailyLoad', () => {
  const task = (courseId, minutes) => ({ courseId, courseName: courseId.toUpperCase(), minutes });

  it('adds up the minutes of each course, also for days without work', () => {
    const plan = { '2026-07-07': [task('cs', 60), task('bio', 30), task('cs', 90)] };
    expect(dailyLoad(plan, '2026-07-06', 2)).toEqual([
      { date: '2026-07-06', courses: [], minutes: 0 },
      {
        date: '2026-07-07',
        courses: [
          { courseId: 'cs', courseName: 'CS', minutes: 150 },
          { courseId: 'bio', courseName: 'BIO', minutes: 30 },
        ],
        minutes: 180,
      },
    ]);
  });
});

describe('semesterSpan', () => {
  const exam = (date) => ({ id: 'cs', name: 'CS', assessments: [{ type: 'exam', date, description: '' }] });

  it('places today, the exams and the months between the first and last day', () => {
    const span = semesterSpan({ '2026-06-21': [] }, [exam('2026-07-11')], '2026-07-06');
    expect(span.today).toBe(0.75);
    expect(span.months).toEqual([{ label: 'Jul', at: 0.5 }]);
    expect(span.assessments).toMatchObject([{ courseId: 'cs', date: '2026-07-11', days: 5, at: 1 }]);
  });

  it('is empty when everything is on one day', () => {
    expect(semesterSpan({ '2026-07-06': [] }, [exam('TBD')], '2026-07-06')).toBeNull();
  });
});
