// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import ReminderSettings from './ReminderSettings';
import { loadReminderSettings } from '../lib/reminders';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stubNotification(permission, requestResult = permission) {
  const instances = [];
  function MockNotification(title, options) {
    this.title = title;
    this.options = options;
    this.close = vi.fn();
    instances.push(this);
  }
  MockNotification.permission = permission;
  MockNotification.requestPermission = vi.fn(async () => {
    MockNotification.permission = requestResult;
    return requestResult;
  });
  vi.stubGlobal('Notification', MockNotification);
  return { MockNotification, instances };
}

describe('ReminderSettings', () => {
  it('explains that reminders arrive only while StudyOS is open', () => {
    stubNotification('default');
    render(<ReminderSettings />);
    screen.getByRole('heading', { name: 'Reminders' });
    screen.getByText(/only while StudyOS is open in a tab or running as an installed app/i);
  });

  it('requests permission when turning on a reminder and saves to localStorage', async () => {
    const { MockNotification } = stubNotification('default', 'granted');
    render(<ReminderSettings />);

    const dailyCheckbox = screen.getByLabelText(/Daily study reminder/i);
    fireEvent.click(dailyCheckbox);

    await screen.findByRole('button', { name: 'Send test notification' });
    expect(MockNotification.requestPermission).toHaveBeenCalledTimes(1);
    expect(dailyCheckbox.checked).toBe(true);
    expect(loadReminderSettings().dailyEnabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Daily reminder time'), { target: { value: '08:30' } });
    expect(loadReminderSettings().dailyTime).toBe('08:30');
  });

  it('keeps reminders off and warns when permission is denied or dismissed', async () => {
    stubNotification('default', 'default');
    render(<ReminderSettings />);

    const eveningCheckbox = screen.getByRole('checkbox', { name: /Evening reminder/i });
    fireEvent.click(eveningCheckbox);

    await screen.findByRole('alert');
    expect(eveningCheckbox.checked).toBe(false);
    expect(loadReminderSettings().eveningEnabled).toBe(false);
  });

  it('shows a warning when notifications are blocked in browser settings', () => {
    stubNotification('denied');
    render(<ReminderSettings />);
    screen.getByText('Notifications are blocked');
    expect(screen.getByLabelText(/Daily study reminder/i).disabled).toBe(true);
  });

  it('shows an informative notice when the Notification API is unavailable', () => {
    vi.stubGlobal('Notification', undefined);
    render(<ReminderSettings />);
    screen.getByText('Notifications are not available here');
    expect(screen.getByLabelText(/Daily study reminder/i).disabled).toBe(true);
  });

  it('sends a test notification when permission is granted', async () => {
    const { instances } = stubNotification('granted');
    render(<ReminderSettings />);

    fireEvent.click(screen.getByRole('button', { name: 'Send test notification' }));
    await screen.findByText('Test notification sent.');
    expect(instances).toHaveLength(1);
  });
});
