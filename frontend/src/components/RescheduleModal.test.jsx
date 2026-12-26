// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import RescheduleModal from './RescheduleModal';

const TODAY = '2026-07-06';

const WARNINGS = {
  assessments: [
    {
      courseId: 'c1',
      courseName: 'CS 101',
      type: 'exam',
      date: '2026-07-10',
      description: '',
      conceptCount: 3,
    },
  ],
  fix: { action: 'reschedule' },
};

function stubChat(replies) {
  const queue = [...replies];
  const fetchMock = vi.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => queue.shift(),
  }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00`));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function sendReply(text) {
  fireEvent.change(await screen.findByLabelText('Message'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
}

describe('RescheduleModal', () => {
  it('shows the warning after the plan changes', async () => {
    const onRescheduled = vi.fn();
    stubChat([
      { message: 'Which days?' },
      {
        message: 'Done.',
        diff: { newTotal: 8, newRange: { start: '2026-07-06', end: '2026-07-20' } },
        warnings: WARNINGS,
      },
    ]);
    render(<RescheduleModal open onClose={() => {}} onRescheduled={onRescheduled} />);

    await screen.findByText('Which days?');
    expect(screen.queryByRole('status')).toBeNull();
    await sendReply('Weekdays only');

    const banner = (await screen.findByText(/aren't planned/)).closest('[role="status"]');
    expect(banner.textContent).toContain("3 topics aren't planned before your CS 101 exam Jul 10.");
    expect(banner.textContent).toContain('Reschedule to fit them in.');
    expect(screen.queryByRole('button', { name: 'Reschedule' })).toBeNull();
    expect(onRescheduled).toHaveBeenCalled();
  });

  it('shows no warning when the plan changes cleanly', async () => {
    stubChat([
      { message: 'Which days?' },
      { message: 'Done.', diff: { newTotal: 8, newRange: null }, warnings: { assessments: [], fix: null } },
    ]);
    render(<RescheduleModal open onClose={() => {}} onRescheduled={() => {}} />);

    await screen.findByText('Which days?');
    await sendReply('Weekdays only');

    await screen.findByText(/Schedule updated/);
    expect(screen.queryByText(/planned before/)).toBeNull();
  });

  it('sends a suggested reply as it is', async () => {
    const fetchMock = stubChat([{ message: 'What changed?' }, { message: 'Ok' }]);
    render(<RescheduleModal open onClose={() => {}} onRescheduled={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'I missed the last few days' }));

    await screen.findByText('Ok');
    const { messages } = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(messages.at(-1)).toEqual({ role: 'user', content: 'I missed the last few days' });
    expect(screen.queryByRole('button', { name: 'I missed the last few days' })).toBeNull();
  });

  it('closes with Escape, and gives the focus back', async () => {
    stubChat([{ message: 'What changed?' }]);
    const opener = document.body.appendChild(document.createElement('button'));
    opener.focus();
    const onClose = vi.fn();
    const { rerender } = render(<RescheduleModal open onClose={onClose} onRescheduled={() => {}} />);
    await screen.findByText('What changed?');
    expect(document.activeElement).toBe(screen.getByRole('dialog'));

    fireEvent.keyDown(document.activeElement, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    rerender(<RescheduleModal open={false} onClose={onClose} onRescheduled={() => {}} />);
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('still plans again when there is no AI provider', async () => {
    const fetchMock = vi.fn(async (url) =>
      url.endsWith('/chat')
        ? { ok: false, status: 400, json: async () => ({ error: 'Choose an AI provider in Settings.' }) }
        : { ok: true, status: 200, json: async () => ({}) }
    );
    vi.stubGlobal('fetch', fetchMock);
    const onRescheduled = vi.fn();
    const onClose = vi.fn();
    render(<RescheduleModal open onClose={onClose} onRescheduled={onRescheduled} />);
    await screen.findByText('Choose an AI provider in Settings.');
    fireEvent.click(screen.getByRole('button', { name: 'Replan from today' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onRescheduled).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls.at(-1)[0]).toMatch(/\/schedule\/generate$/);
  });

  it('sends the local date with every message', async () => {
    const fetchMock = stubChat([{ message: 'Which days?' }, { message: 'Ok' }]);
    render(<RescheduleModal open onClose={() => {}} onRescheduled={() => {}} />);

    await screen.findByText('Which days?');
    await sendReply('Weekdays only');
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    for (const [, options] of fetchMock.mock.calls) {
      const body = JSON.parse(options.body);
      expect(body.mode).toBe('reschedule');
      expect(body.today).toBe(TODAY);
    }
  });
});
