// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import CalendarSettings from './CalendarSettings';
import { API_BASE } from '../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('CalendarSettings', () => {
  it('explains local-only subscriptions vs Google Calendar file import', () => {
    render(<CalendarSettings />);
    screen.getByRole('heading', { name: 'Calendar feed' });
    screen.getByText(/Apple Calendar or Outlook/i);
    screen.getByText(/Google Calendar.*download the file/i);
  });

  it('updates the feed address when included items change and disables actions when none are chosen', () => {
    render(<CalendarSettings />);
    const address = screen.getByLabelText('Calendar feed address');
    expect(address.textContent).toBe(`${API_BASE}/calendar/studyos.ics`);

    fireEvent.click(screen.getByLabelText('To-dos'));
    expect(address.textContent).toBe(`${API_BASE}/calendar/studyos.ics?include=plan,exams`);

    fireEvent.click(screen.getByLabelText('Study plan'));
    fireEvent.click(screen.getByLabelText('Exams and quizzes'));
    expect(screen.getByRole('button', { name: 'Copy address' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Download .ics' }).disabled).toBe(true);
    screen.getByText('Choose at least one item to include.');
  });

  it('copies the feed address and reports clipboard failures clearly', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });

    render(<CalendarSettings />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy address' }));

    await screen.findByText('Address copied.');
    expect(writeText).toHaveBeenCalledWith(`${API_BASE}/calendar/studyos.ics`);

    writeText.mockRejectedValueOnce(new Error('denied'));
    fireEvent.click(screen.getByRole('button', { name: 'Copy address' }));
    await screen.findByText(/did not allow copying/i);
  });

  it('downloads the .ics file with selected filters and shows an error on failure', async () => {
    const createObjectURL = vi.fn(() => 'blob:test');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const fetchMock = vi.fn(async () => ({
      ok: true,
      text: async () => 'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n',
    }));
    vi.stubGlobal('fetch', fetchMock);

    render(<CalendarSettings />);
    fireEvent.click(screen.getByLabelText('Exams and quizzes'));
    fireEvent.click(screen.getByRole('button', { name: 'Download .ics' }));

    await screen.findByText('Calendar file downloaded.');
    expect(fetchMock).toHaveBeenCalledWith(`${API_BASE}/calendar/studyos.ics?include=plan,todos&download=1`);
    expect(createObjectURL).toHaveBeenCalledTimes(1);

    fetchMock.mockRejectedValueOnce(new Error('network down'));
    fireEvent.click(screen.getByRole('button', { name: 'Download .ics' }));
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/Can't reach StudyOS/);
    });
  });
});
