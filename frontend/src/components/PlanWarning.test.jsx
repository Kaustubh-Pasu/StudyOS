// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import PlanWarning from './PlanWarning';

afterEach(cleanup);

const WARNINGS = {
  assessments: [
    {
      courseId: 'c1',
      courseName: 'CS 101',
      type: 'exam',
      date: '2026-07-10',
      description: '',
      conceptCount: 12,
    },
  ],
  fix: { action: 'increase_hours', dailyHours: 3.5 },
};

describe('PlanWarning', () => {
  it('renders nothing when there is nothing to warn about', () => {
    const { container } = render(<PlanWarning warnings={null} />);
    expect(container.firstChild).toBeNull();
    cleanup();
    const empty = render(<PlanWarning warnings={{ assessments: [], fix: null }} />);
    expect(empty.container.firstChild).toBeNull();
  });

  it('announces the items and advice as a status', () => {
    render(<PlanWarning warnings={WARNINGS} />);
    const status = screen.getByRole('status');
    expect(status.textContent).toContain("12 topics won't fit before your CS 101 exam Jul 10.");
    expect(status.textContent).toContain('3.5 h/day would cover them.');
    expect(screen.queryByRole('button', { name: 'Reschedule' })).toBeNull();
  });

  it('shows one line for an exam attached to several modules', () => {
    const entry = WARNINGS.assessments[0];
    const merged = { ...WARNINGS, assessments: [{ ...entry, conceptCount: 5 }, { ...entry, conceptCount: 7 }] };
    const { container } = render(<PlanWarning warnings={merged} />);
    const items = container.querySelectorAll('.notice__title');
    expect(items).toHaveLength(1);
    expect(items[0].textContent).toBe("12 topics won't fit before your CS 101 exam Jul 10.");
  });

  it('offers to plan again when that solves it', () => {
    const replan = { ...WARNINGS, fix: { action: 'reschedule' } };
    render(<PlanWarning warnings={replan} onReschedule={() => {}} onReplanned={() => {}} />);
    screen.getByRole('button', { name: 'Replan from today' });
    expect(screen.queryByRole('button', { name: 'Reschedule' })).toBeNull();
  });

  it('offers a Reschedule button when given a handler', () => {
    const onReschedule = vi.fn();
    render(<PlanWarning warnings={WARNINGS} onReschedule={onReschedule} onReplanned={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reschedule' }));
    expect(onReschedule).toHaveBeenCalledTimes(1);
  });
});
