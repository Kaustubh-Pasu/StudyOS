import { describe, it, expect } from 'vitest';
import { assessmentsByDate, buildCalendarCells, getCellState, isCellSelectable, formatDisplayDate, todosByDate } from './calendar.js';

describe('buildCalendarCells', () => {
  it('always returns a length that is a multiple of 7', () => {
    // Test several months with different starting weekdays
    expect(buildCalendarCells(2026, 5).length % 7).toBe(0); // June 2026 (starts Mon)
    expect(buildCalendarCells(2026, 0).length % 7).toBe(0); // Jan 2026 (starts Thu)
    expect(buildCalendarCells(2026, 1).length % 7).toBe(0); // Feb 2026 (starts Sun)
  });

  it('places leading null cells for the starting weekday offset', () => {
    // June 2026 starts on Monday (index 1), so Sunday slot should be null
    const cells = buildCalendarCells(2026, 5);
    expect(cells[0]).toBeNull();
    expect(cells[1]).not.toBeNull();
    expect(cells[1].day).toBe(1);
    expect(cells[1].dateStr).toBe('2026-06-01');
  });

  it('produces correct dateStr for first and last days of month', () => {
    const cells = buildCalendarCells(2026, 5).filter(Boolean);
    expect(cells[0].dateStr).toBe('2026-06-01');
    expect(cells[cells.length - 1].dateStr).toBe('2026-06-30');
  });

  it('includes exactly as many real cells as days in the month', () => {
    const juneCell = buildCalendarCells(2026, 5).filter(Boolean); // 30 days
    expect(juneCell.length).toBe(30);

    const febCells = buildCalendarCells(2026, 1).filter(Boolean); // 28 days (non-leap)
    expect(febCells.length).toBe(28);

    const leapFebCells = buildCalendarCells(2028, 1).filter(Boolean); // 29 days (leap year)
    expect(leapFebCells.length).toBe(29);
  });
});

describe('getCellState', () => {
  it('returns no work and taskCount 0 for a date not in the schedule', () => {
    const state = getCellState('2026-06-01', {}, '2026-06-12');
    expect(state.hasWork).toBe(false);
    expect(state.taskCount).toBe(0);
    expect(state.allDone).toBe(false);
  });

  it('identifies today correctly', () => {
    expect(getCellState('2026-06-12', {}, '2026-06-12').isToday).toBe(true);
    expect(getCellState('2026-06-11', {}, '2026-06-12').isToday).toBe(false);
  });

  it('identifies today with no scheduled work', () => {
    const state = getCellState('2026-06-12', {}, '2026-06-12');
    expect(state.isToday).toBe(true);
    expect(state.hasWork).toBe(false);
    expect(state.taskCount).toBe(0);
  });

  it('sets allDone only when every task is completed', () => {
    const schedule = {
      '2026-06-15': [
        { id: '1', completed: true },
        { id: '2', completed: true },
      ],
    };
    expect(getCellState('2026-06-15', schedule, '2026-06-12').allDone).toBe(true);
  });

  it('does not set allDone when at least one task is incomplete', () => {
    const schedule = {
      '2026-06-15': [
        { id: '1', completed: true },
        { id: '2', completed: false },
      ],
    };
    const state = getCellState('2026-06-15', schedule, '2026-06-12');
    expect(state.hasWork).toBe(true);
    expect(state.allDone).toBe(false);
    expect(state.taskCount).toBe(2);
  });
});

describe('isCellSelectable', () => {
  it('is selectable when there is work, regardless of today', () => {
    expect(isCellSelectable({ hasWork: true, isToday: false })).toBe(true);
  });

  it('is selectable for today even with no work', () => {
    expect(isCellSelectable({ hasWork: false, isToday: true })).toBe(true);
  });

  it('is not selectable for a non-today date with no work', () => {
    expect(isCellSelectable({ hasWork: false, isToday: false })).toBe(false);
  });
});

describe('formatDisplayDate', () => {
  it('formats a date as short weekday, short month, and day', () => {
    expect(formatDisplayDate('2026-06-15')).toBe('Mon, Jun 15');
  });

  it('does not zero-pad single-digit days', () => {
    expect(formatDisplayDate('2026-06-01')).toBe('Mon, Jun 1');
  });
});

describe('assessmentsByDate', () => {
  it('groups the real dates of every course', () => {
    const exam = (date) => ({ type: 'exam', date, description: '' });
    const byDate = assessmentsByDate([
      { id: 'cs', name: 'CS', assessments: [exam('2026-06-15'), exam('TBD')] },
      { id: 'bio', name: 'BIO', assessments: [exam('2026-06-15')] },
      { id: 'art', name: 'ART' },
    ]);
    expect([...byDate.keys()]).toEqual(['2026-06-15']);
    expect(byDate.get('2026-06-15').map((a) => a.courseId)).toEqual(['cs', 'bio']);
  });
});

describe('todosByDate', () => {
  it('groups dated to-dos and leaves undated ones out', () => {
    const byDate = todosByDate([
      { id: '1', title: 'Essay', dueOn: '2026-06-15' },
      { id: '2', title: 'Lab', dueOn: '2026-06-15' },
      { id: '3', title: 'Pens', dueOn: null },
    ]);
    expect([...byDate.keys()]).toEqual(['2026-06-15']);
    expect(byDate.get('2026-06-15').map((todo) => todo.id)).toEqual(['1', '2']);
  });
});
