// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';
import CommandPalette from './CommandPalette';
import { FocusProvider, useFocus } from '../lib/focusTimer';

vi.mock('../lib/focusTimer', async () => {
  const actual = await vi.importActual('../lib/focusTimer');
  return {
    ...actual,
    useFocus: vi.fn(() => actual.useFocus()),
  };
});

const TODAY = '2026-07-06';

const TOPICS = [
  { id: 't1', name: 'Sorting', courseId: 'c1', courseName: 'CS 101', status: 'planned' },
  { id: 't2', name: 'Photosynthesis', courseId: 'c2', courseName: 'BIO 110', status: 'planned' },
];

const COURSES = [
  { id: 'c1', name: 'CS 101' },
  { id: 'c2', name: 'BIO 110' },
];

function respond(body, ok = true) {
  return { ok, status: ok ? 200 : 500, json: async () => body };
}

function stubApi({ topics = TOPICS, courses = COURSES, topicsOk = true, generateOk = true, todoOk = true } = {}) {
  const fetchMock = vi.fn(async (url, options = {}) => {
    const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
    const method = options.method ?? 'GET';
    if (path === '/topics') return topicsOk ? respond(topics) : respond({ error: 'Failed to load topics.' }, false);
    if (path === '/courses') return respond(courses);
    if (path === '/schedule/generate' && method === 'POST') {
      return generateOk ? respond({ ok: true }) : respond({ error: 'Failed to replan. Try again.' }, false);
    }
    if (path === '/todos' && method === 'POST') {
      return todoOk
        ? respond({ id: 'n1', title: 'essay', dueOn: null, dueTime: null, courseId: null }, true)
        : respond({ error: 'Failed to add this. Try again.' }, false);
    }
    return respond({}, false);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderPalette(props = {}) {
  const onNavigate = vi.fn();
  const onOpenTopic = vi.fn();
  const onAddCourse = vi.fn();
  render(
    <FocusProvider>
      <button type="button">Outside</button>
      <CommandPalette onNavigate={onNavigate} onOpenTopic={onOpenTopic} onAddCourse={onAddCourse} {...props} />
    </FocusProvider>,
  );
  return { onNavigate, onOpenTopic, onAddCourse };
}

function openWithCtrlK() {
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00`));
  stubApi();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  useFocus.mockReset();
  useFocus.mockImplementation(() => ({ start: () => {}, active: null }));
});

describe('opening and closing', () => {
  it('opens with ⌘K as well as Ctrl+K', async () => {
    renderPalette();
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    await screen.findByRole('combobox', { name: 'Search' });
  });

  it('opens with Ctrl+K and puts focus in the search field', async () => {
    renderPalette();
    openWithCtrlK();
    const field = await screen.findByRole('combobox', { name: 'Search' });
    expect(document.activeElement).toBe(field);
    expect(screen.getByRole('dialog', { name: 'Search' })).toBeTruthy();
  });

  it('opens with / when the student is not typing', async () => {
    renderPalette();
    fireEvent.keyDown(window, { key: '/' });
    await screen.findByRole('combobox', { name: 'Search' });
  });

  it('does not open with / while a text field is focused', () => {
    render(
      <FocusProvider>
        <input aria-label="Notes" />
        <CommandPalette onNavigate={() => {}} onOpenTopic={() => {}} onAddCourse={() => {}} />
      </FocusProvider>,
    );
    screen.getByLabelText('Notes').focus();
    fireEvent.keyDown(screen.getByLabelText('Notes'), { key: '/' });
    expect(screen.queryByRole('dialog', { name: 'Search' })).toBeNull();
  });

  it('does not open with / while another dialog is open', () => {
    renderPalette();
    const other = document.createElement('div');
    other.setAttribute('role', 'dialog');
    other.setAttribute('aria-modal', 'true');
    document.body.append(other);
    fireEvent.keyDown(window, { key: '/' });
    expect(screen.queryByRole('dialog', { name: 'Search' })).toBeNull();
    other.remove();
  });

  it('closes with Escape and gives focus back', async () => {
    renderPalette();
    const outside = screen.getByRole('button', { name: 'Outside' });
    outside.focus();
    openWithCtrlK();
    await screen.findByRole('combobox', { name: 'Search' });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search' }), { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Search' })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(outside));
  });

  it('opens from the search button', async () => {
    renderPalette();
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await screen.findByRole('combobox', { name: 'Search' });
  });
});

describe('choosing a result', () => {
  it('goes to a screen with the arrows and Enter', async () => {
    const { onNavigate } = renderPalette();
    openWithCtrlK();
    const field = await screen.findByRole('combobox', { name: 'Search' });
    fireEvent.change(field, { target: { value: 'schedule' } });
    await screen.findByRole('option', { name: /Schedule/ });
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    fireEvent.keyDown(field, { key: 'ArrowUp' });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onNavigate).toHaveBeenCalledWith('schedule');
    expect(screen.queryByRole('dialog', { name: 'Search' })).toBeNull();
  });

  it('opens Schedule when that name is typed', async () => {
    const { onNavigate } = renderPalette();
    openWithCtrlK();
    const field = await screen.findByRole('combobox', { name: 'Search' });
    fireEvent.change(field, { target: { value: 'schedule' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onNavigate).toHaveBeenCalledWith('schedule');
    expect(screen.queryByRole('dialog', { name: 'Search' })).toBeNull();
  });

  it('opens a topic from the ranked list', async () => {
    const { onOpenTopic } = renderPalette();
    openWithCtrlK();
    const field = await screen.findByRole('combobox', { name: 'Search' });
    fireEvent.change(field, { target: { value: 'photo' } });
    await screen.findByRole('option', { name: /Photosynthesis/ });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onOpenTopic).toHaveBeenCalledWith('t2');
  });

  it('adds a course from the actions', async () => {
    const { onAddCourse } = renderPalette();
    openWithCtrlK();
    const field = await screen.findByRole('combobox', { name: 'Search' });
    fireEvent.change(field, { target: { value: 'add course' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onAddCourse).toHaveBeenCalled();
  });

  it('replans from today and tells the rest of the app', async () => {
    const fetchMock = stubApi();
    const heard = vi.fn();
    window.addEventListener('studyos:plan-changed', heard);
    renderPalette();
    openWithCtrlK();
    const field = await screen.findByRole('combobox', { name: 'Search' });
    fireEvent.change(field, { target: { value: 'replan' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(heard).toHaveBeenCalled());
    const posted = fetchMock.mock.calls.find(([url, options]) => url.endsWith('/schedule/generate') && options?.method === 'POST');
    expect(JSON.parse(posted[1].body)).toEqual({ today: TODAY });
    window.removeEventListener('studyos:plan-changed', heard);
  });

  it('keeps the palette open when replanning fails', async () => {
    stubApi({ generateOk: false });
    renderPalette();
    openWithCtrlK();
    const field = await screen.findByRole('combobox', { name: 'Search' });
    fireEvent.change(field, { target: { value: 'replan' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect((await screen.findByRole('alert')).textContent).toMatch(/replan/i);
    expect(screen.getByRole('dialog', { name: 'Search' })).toBeTruthy();
  });

  it('starts a focus timer for a chosen topic', async () => {
    const start = vi.fn();
    useFocus.mockReturnValue({ start, active: null });
    renderPalette();
    openWithCtrlK();
    const field = await screen.findByRole('combobox', { name: 'Search' });
    fireEvent.change(field, { target: { value: 'focus' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await screen.findByText('Pick a topic to start a focus timer.');
    fireEvent.change(field, { target: { value: 'sort' } });
    await screen.findByRole('option', { name: /Sorting/ });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(start).toHaveBeenCalledWith(expect.objectContaining({
      id: 't1',
      conceptName: 'Sorting',
      courseId: 'c1',
      courseName: 'CS 101',
    }));
  });

  it('adds the typed text as a to-do from the last row', async () => {
    const fetchMock = stubApi();
    renderPalette();
    openWithCtrlK();
    const field = await screen.findByRole('combobox', { name: 'Search' });
    fireEvent.change(field, { target: { value: 'essay draft' } });
    const list = await screen.findByRole('listbox');
    const options = within(list).getAllByRole('option');
    expect(options.at(-1).textContent).toContain('Add to-do “essay draft”');
    fireEvent.click(options.at(-1));
    await waitFor(() => {
      const posted = fetchMock.mock.calls.find(([url, options]) => url.endsWith('/todos') && options?.method === 'POST');
      expect(posted).toBeTruthy();
    });
  });
});

describe('problems', () => {
  it('still shows screens when topics cannot be loaded', async () => {
    stubApi({ topicsOk: false });
    renderPalette();
    openWithCtrlK();
    await screen.findByRole('option', { name: /Today/ });
    expect((await screen.findByRole('alert')).textContent).toMatch(/topic/i);
  });

  it('keeps the typed text when a to-do cannot be saved', async () => {
    stubApi({ todoOk: false });
    renderPalette();
    openWithCtrlK();
    const field = await screen.findByRole('combobox', { name: 'Search' });
    fireEvent.change(field, { target: { value: 'essay draft' } });
    fireEvent.click(await screen.findByRole('option', { name: /Add to-do/ }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/try again/i);
    expect(field.value).toBe('essay draft');
    expect(screen.getByRole('dialog', { name: 'Search' })).toBeTruthy();
  });
});

describe('shortcuts', () => {
  it('goes to Today with g then t', () => {
    const { onNavigate } = renderPalette();
    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 't' });
    expect(onNavigate).toHaveBeenCalledWith('dashboard');
  });

  it('does not jump screens with g then t while typing', () => {
    const onNavigate = vi.fn();
    render(
      <FocusProvider>
        <input aria-label="Notes" />
        <CommandPalette onNavigate={onNavigate} onOpenTopic={() => {}} onAddCourse={() => {}} />
      </FocusProvider>,
    );
    screen.getByLabelText('Notes').focus();
    fireEvent.keyDown(screen.getByLabelText('Notes'), { key: 'g' });
    fireEvent.keyDown(screen.getByLabelText('Notes'), { key: 't' });
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('lists the shortcuts when ? is pressed', async () => {
    renderPalette();
    fireEvent.keyDown(window, { key: '?' });
    const help = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(help).getAllByText('Open search').length).toBeGreaterThan(0);
    expect(within(help).getByText('Go to Today')).toBeTruthy();
  });
});

describe('while something is loading', () => {
  it('keeps the chosen row when results arrive', async () => {
    let arrive;
    const answer = fetch;
    vi.stubGlobal('fetch', vi.fn((url, options) => (
      url.endsWith('/topics')
        ? new Promise((resolve) => { arrive = () => resolve(respond([{ ...TOPICS[0], name: 'Repetition' }])); })
        : answer(url, options)
    )));
    renderPalette();
    openWithCtrlK();
    const input = screen.getByRole('combobox', { name: 'Search' });
    fireEvent.change(input, { target: { value: 'rep' } });
    fireEvent.keyDown(input, { key: 'ArrowUp' }); // the last row adds a to-do
    const chosen = input.getAttribute('aria-activedescendant');
    expect(chosen).toMatch(/^palette-todo/);
    arrive();
    await screen.findByRole('option', { name: /Repetition/ });
    expect(input.getAttribute('aria-activedescendant')).toBe(chosen);
  });

  it('is not closed by a request from before it was opened again', async () => {
    let finish;
    const answer = fetch;
    vi.stubGlobal('fetch', vi.fn((url, options) => (
      options?.method === 'POST' ? new Promise((resolve) => { finish = () => resolve(respond({ id: 'n1' })); }) : answer(url, options)
    )));
    renderPalette();
    openWithCtrlK();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'buy milk' } });
    fireEvent.click(await screen.findByRole('option', { name: /buy milk/ }));
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
    openWithCtrlK();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'something else' } });
    finish();
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(screen.getByRole('combobox').value).toBe('something else');
  });
});

it('closes alone with Escape, also from its Close button', () => {
  const underneath = vi.fn();
  window.addEventListener('keydown', underneath);
  renderPalette();
  openWithCtrlK();
  underneath.mockClear();
  fireEvent.keyDown(screen.getByRole('button', { name: 'Close' }), { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(underneath).not.toHaveBeenCalled();
  window.removeEventListener('keydown', underneath);
});
