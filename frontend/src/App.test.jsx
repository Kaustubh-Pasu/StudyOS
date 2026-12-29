// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import App from './App';
import { API_BASE } from './lib/api';

const BANNER = 'Choose an AI provider in Settings to enable syllabus parsing and chat.';

function stubSettings(ready) {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  const mockFetch = vi.fn(async (url) =>
    url.endsWith('/settings')
      ? { ok: true, json: async () => ({ provider: 'gemini', ready, providers: [] }) }
      : { ok: false, status: 404, json: async () => ({}) }
  );
  vi.stubGlobal('fetch', mockFetch);
  return mockFetch;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AI provider banner', () => {
  it('appears when no provider is ready', async () => {
    stubSettings(false);
    render(<App />);
    await screen.findByText(BANNER);
  });

  it('stays hidden when a provider is ready', async () => {
    const mockFetch = stubSettings(true);
    render(<App />);
    await waitFor(() => expect(mockFetch.mock.calls.length).toBeGreaterThan(2));
    await new Promise((resolve) => setTimeout(resolve));
    expect(screen.queryByText(BANNER)).toBeNull();
  });
});

describe('changing your data in Settings', () => {
  const COURSE = { id: 'bio', name: 'BIO 110' };
  const STORAGE = {
    folder: '/data',
    inDocker: false,
    files: [],
    counts: { courses: 1, concepts: 1, finished: 0 },
    environmentKeys: [],
  };
  const PREVIEW = {
    exportedAt: null,
    hasPreferences: false,
    courses: [{ ...COURSE, conceptCount: 1, finishedCount: 0, status: 'new' }],
  };

  // A small stand-in for the server: importing adds the course, deleting clears it.
  function stubServer(courses) {
    stubSettings(true);
    const ok = (body) => ({ ok: true, json: async () => body });
    const routes = {
      'GET /settings': () => ok({ provider: 'x', ready: true, providers: [{ id: 'x', label: 'X', keyMode: 'none', baseUrl: '', model: '' }] }),
      'GET /courses': () => ok(courses),
      'GET /data': () => ok(STORAGE),
      'POST /data/import/preview': () => ok(PREVIEW),
      'POST /data/import': () => {
        courses = [COURSE];
        return ok({ courseCount: 1, planned: true });
      },
      'DELETE /data': () => {
        courses = [];
        return ok({ ok: true });
      },
    };
    vi.stubGlobal('fetch', vi.fn(async (url, options) => {
      const path = url.slice(API_BASE.length).split('?')[0];
      const route = routes[`${options?.method ?? 'GET'} ${path}`];
      return route ? route() : { ok: false, status: 404, json: async () => ({}) };
    }));
  }

  async function openSettings() {
    render(<App />);
    await screen.findByRole('heading', { name: /Add a Course|Courses/ }); // the landing screen
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    await screen.findByText(/Stored on this computer/);
  }

  it('lists an imported course in the sidebar right away', async () => {
    stubServer([]);
    await openSettings();
    const file = new File(['{}'], 'a.json');
    file.text = async () => '{}'; // jsdom doesn't implement it
    fireEvent.change(screen.getByLabelText('Export file to import'), { target: { files: [file] } });
    fireEvent.click(await screen.findByRole('button', { name: 'Add 1 course' }));
    await screen.findByRole('button', { name: 'BIO 110' });
  });

  it('opens the create screen with the system theme after deleting everything', async () => {
    stubServer([COURSE]);
    await openSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }));
    expect(document.documentElement.dataset.theme).toBe('dark');

    fireEvent.click(screen.getByRole('button', { name: 'Delete everything' }));
    fireEvent.change(screen.getByLabelText(/Type delete/), { target: { value: 'delete' } });
    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));

    await screen.findByRole('heading', { name: 'Add a Course' });
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(document.activeElement).toBe(screen.getByRole('main'));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'BIO 110' })).toBeNull());
  });
});

describe('a change of day', () => {
  const TODAY = '2026-07-06';

  function stubDashboard() {
    stubSettings(true);
    const ok = (body) => ({ ok: true, status: 200, json: async () => body });
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const path = url.slice(API_BASE.length).split('?')[0];
      if (path === '/preferences') return ok({});
      if (path === '/settings') return ok({ ready: true });
      if (path === '/schedule') return ok({ [TODAY]: [{ id: 't1', conceptName: 'Recursion', courseName: 'CS 101', courseId: 'cs', difficulty: 3, minutes: 90, completed: false }] });
      if (path === '/schedule/warnings') return ok({ assessments: [], fix: null });
      if (path === '/courses') return ok([{ id: 'cs', name: 'CS 101' }]);
      if (path === '/todos') return ok([]);
      if (path === '/insights') return ok({ streak: { current: 0 } });
      if (path === '/cards/queue') return ok({ due: 0, cards: [], nextDue: null });
      return { ok: false, status: 404, json: async () => ({}) };
    }));
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${TODAY}T12:00:00`));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps an unfinished quick-add when the date changes', async () => {
    stubDashboard();
    render(<App />);
    const field = await screen.findByLabelText('Add a to-do');
    fireEvent.change(field, { target: { value: 'essay friday' } });
    expect(field.value).toBe('essay friday');

    vi.setSystemTime(new Date('2026-07-07T00:05:00'));
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(screen.getByLabelText('Add a to-do').value).toBe('essay friday');
    await screen.findByText(/Tuesday, July 7/);
  });

  it('moves the open schedule from the old today to the new one', async () => {
    stubDashboard();
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Schedule' }));
    await screen.findByRole('heading', { name: /Monday, July 6/ });

    vi.setSystemTime(new Date('2026-07-07T00:05:00'));
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    await screen.findByRole('heading', { name: /Tuesday, July 7/ });
  });
});

describe('the setup link in the sidebar', () => {
  // `preferencesOk` is whether study hours are saved.
  function stubSetup({ courses, preferencesOk }) {
    stubSettings(true);
    const fetchMock = vi.fn(async (url) => {
      const path = url.slice(API_BASE.length).split('?')[0];
      if (path === '/preferences') return { ok: preferencesOk, json: async () => ({}) };
      if (path === '/settings') return { ok: true, json: async () => ({ ready: true }) };
      if (path === '/courses') return { ok: true, json: async () => courses };
      if (path === '/chat') return { ok: true, json: async () => ({ message: 'Which days?' }) };
      return { ok: false, status: 404, json: async () => ({}) };
    });
    vi.stubGlobal('fetch', fetchMock);
    window.HTMLElement.prototype.scrollIntoView = vi.fn(); // jsdom lacks it; the chat calls it
    return fetchMock;
  }

  const COURSES = [{ id: 'bio', name: 'BIO 110' }];
  const firstChatMessage = (fetchMock) => {
    const [, options] = fetchMock.mock.calls.find(([url]) => url.endsWith('/chat'));
    return JSON.parse(options.body).messages[0].content;
  };

  it('offers to finish setup when there are courses but no study hours', async () => {
    const fetchMock = stubSetup({ courses: COURSES, preferencesOk: false });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Finish setup' }));
    await screen.findByText('Which days?');
    expect(firstChatMessage(fetchMock)).toContain("Let's set up my study preferences");
    expect(screen.queryByRole('button', { name: 'Revisit setup' })).toBeNull();
  });

  it('offers to revisit setup once study hours are saved', async () => {
    const fetchMock = stubSetup({ courses: COURSES, preferencesOk: true });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Revisit setup' }));
    await screen.findByText('Which days?');
    expect(firstChatMessage(fetchMock)).toContain('review and update my existing study preferences');
    expect(screen.queryByRole('button', { name: 'Finish setup' })).toBeNull();
  });

  it('offers neither before there is a course', async () => {
    stubSetup({ courses: [], preferencesOk: false });
    render(<App />);
    await screen.findByRole('heading', { name: 'Add a Course' });
    expect(screen.queryByRole('button', { name: /setup/ })).toBeNull();
  });
});

describe('editing a course', () => {
  const REVIEWED = {
    id: 'cs', courseId: 'cs', name: 'CS 1', version: 'v1', confirmedAt: '2026-07-02T18:05:00.000Z',
    modules: [{ id: 'm1', name: 'Arrays', concepts: [{ id: 'c1', name: 'Sorting', difficulty: 3 }] }],
    dates: [],
    finishedIds: [],
    files: [],
  };
  const UNREVIEWED = { ...REVIEWED, confirmedAt: undefined };
  const PANEL = 'You have unsaved changes.';

  // Stands in for the server: one course, which a save renames and marks as reviewed.
  // Without a course the app opens the create screen.
  function stubCourse(stored, { ready = true } = {}) {
    stubSettings(ready);
    const ok = (body) => ({ ok: true, status: 200, json: async () => body });
    const routes = {
      'GET /preferences': () => ok({}),
      'GET /settings': () => ok({ ready, providers: [] }),
      'GET /courses': () => ok(stored ? [stored] : []),
      'GET /courses/cs': () => ok(stored),
      'PUT /courses/cs/outline': (body) => {
        stored = { ...REVIEWED, name: body.name, version: 'v2' };
        return ok({ course: stored, plan: 'updated', warnings: { assessments: [], fix: null } });
      },
      'POST /upload': () => ok({
        ...UNREVIEWED,
        modules: [{ id: 'm1', name: 'Arrays', concepts: [] }],
        files: [{ name: 'Pasted text', addedAt: '2026-12-13T18:00:00.000Z' }],
      }),
      'POST /chat': () => ok({ message: 'Which days?' }),
      'GET /data': () => ok({
        folder: '/data', inDocker: false, files: [], environmentKeys: [],
        counts: { courses: 1, concepts: 1, finished: 0 },
      }),
      'POST /data/import/preview': () => ok({
        exportedAt: null,
        hasPreferences: false,
        courses: [{ id: 'bio', name: 'BIO 110', conceptCount: 1, finishedCount: 0, status: 'new' }],
      }),
    };
    const fetchMock = vi.fn(async (url, options) => {
      const path = url.slice(API_BASE.length).split('?')[0];
      const route = routes[`${options?.method ?? 'GET'} ${path}`];
      const body = typeof options?.body === 'string' ? JSON.parse(options.body) : undefined;
      return route ? route(body) : { ok: false, status: 404, json: async () => ({}) };
    });
    vi.stubGlobal('fetch', fetchMock);
    window.HTMLElement.prototype.scrollIntoView = vi.fn(); // jsdom lacks it; the chat calls it
    return fetchMock;
  }

  const click = (name) => fireEvent.click(screen.getByRole('button', { name }));
  const nameField = () => screen.getByLabelText('Course name');
  const rename = (value) => fireEvent.change(nameField(), { target: { value } });
  const chatBody = (fetchMock) =>
    JSON.parse(fetchMock.mock.calls.find(([url]) => url.endsWith('/chat'))[1].body);

  async function openEditor(options) {
    const fetchMock = stubCourse(REVIEWED, options);
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit CS 1' }));
    await screen.findByRole('heading', { name: 'Edit course' });
    await screen.findByRole('button', { name: 'Revisit setup' });
    return fetchMock;
  }

  it.each([
    ['a sidebar link', 'Settings', 'Settings'],
    ['Add course', 'Add course', 'Add a Course'],
    ['the setup link', 'Revisit setup', 'Study Setup'],
    ['the provider banner', 'Open Settings', 'Settings'],
    ['Cancel', 'Cancel', 'Courses'],
  ])('asks before %s discards changes', async (_, buttonName, heading) => {
    await openEditor({ ready: false });
    if (buttonName === 'Open Settings') await screen.findByText(BANNER);
    rename('CS 2');
    click(buttonName);
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: PANEL }));

    click('Keep editing');
    expect(screen.queryByText(PANEL)).toBeNull();
    expect(nameField().value).toBe('CS 2');

    click(buttonName);
    click('Discard changes');
    expect(screen.queryByText(PANEL)).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Edit course' })).toBeNull();
    await screen.findByRole('heading', { name: heading });
  });

  it('leaves at once when nothing was changed', async () => {
    await openEditor();
    click('Cancel');
    expect(screen.queryByText(PANEL)).toBeNull();
    await screen.findByRole('heading', { name: 'Courses' });
  });

  it('stops the tab from closing only while there are unsaved changes', async () => {
    const closes = () =>
      window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    await openEditor();
    expect(closes()).toBe(true);
    rename('CS 2');
    expect(closes()).toBe(false);
    rename('CS 1');
    expect(closes()).toBe(true);
    rename('CS 2');
    click('Cancel');
    click('Discard changes');
    expect(closes()).toBe(true);
  });

  it('stays in the editor after a save and updates the sidebar', async () => {
    await openEditor();
    rename('CS 2');
    click('Save and update plan');
    await screen.findByText('Saved. Your plan was updated.');
    await screen.findByRole('button', { name: 'CS 2' });
    click('Cancel');
    expect(screen.queryByText(PANEL)).toBeNull();
  });

  it('does not tie Revisit setup to a course that was only edited', async () => {
    const fetchMock = await openEditor();
    click('Cancel');
    click('Revisit setup');
    await screen.findByText('Which days?');
    expect(chatBody(fetchMock).course).toBeNull();
  });

  it('opens the setup chat for the course after finishing its review', async () => {
    const fetchMock = stubCourse(UNREVIEWED);
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Finish review of CS 1' }));
    await screen.findByRole('heading', { name: 'Review your course' });
    rename('CS 2');
    click('Save and continue');
    await screen.findByText('Which days?');
    expect(chatBody(fetchMock).course).toEqual({ id: 'cs', name: 'CS 2' });
    expect(screen.queryByText(PANEL)).toBeNull();
  });

  it('does not pull the student back when they left while the review was being saved', async () => {
    const fetchMock = stubCourse(UNREVIEWED);
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Finish review of CS 1' }));
    await screen.findByRole('heading', { name: 'Review your course' });
    let finish;
    fetchMock.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    click('Save and continue');
    click('Settings');
    await screen.findByRole('heading', { name: 'Settings' });
    finish({
      ok: true,
      json: async () => ({ course: REVIEWED, plan: 'updated', warnings: { assessments: [], fix: null } }),
    });
    await new Promise((resolve) => setTimeout(resolve));
    screen.getByRole('heading', { name: 'Settings' });
  });

  it('opens the review straight after an upload, and saves it with an empty module', async () => {
    const fetchMock = stubCourse(null);
    render(<App />);
    await screen.findByRole('heading', { name: 'Add a Course' });
    rename('CS 1');
    click('Paste text');
    fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'Week 1: arrays' } });
    click('Parse Syllabus');
    await screen.findByRole('heading', { name: 'Review your course' });
    screen.getByText(/^No topics were found for Arrays\./);
    const upload = fetchMock.mock.calls.find(([url]) => url.endsWith('/upload'))[1].body;
    expect([...upload.entries()]).toEqual([['courseName', 'CS 1'], ['syllabusText', 'Week 1: arrays']]);
    click('Save and continue');
    await screen.findByText('Which days?');
  });

  it('says when an upload cannot reach the server, and keeps the text', async () => {
    const fetchMock = stubCourse(null);
    render(<App />);
    await screen.findByRole('heading', { name: 'Add a Course' });
    click('Parse Syllabus');
    screen.getByText('Choose a PDF.');
    click('Paste text');
    click('Parse Syllabus');
    screen.getByText('Paste some text.');
    fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'Week 1: arrays' } });
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    click('Parse Syllabus');
    await screen.findByText("Can't reach StudyOS. Check that it is running, then try again.");
    expect(screen.getByLabelText('Text').value).toBe('Week 1: arrays');
  });

  it('keeps unsaved edits when an upload started earlier finishes', async () => {
    const fetchMock = stubCourse(REVIEWED);
    const { container } = render(<App />);
    await screen.findByRole('button', { name: 'Edit CS 1' });
    click('Add course');
    click('Paste text');
    fireEvent.change(container.querySelector('textarea'), { target: { value: 'Week 1: cells' } });
    let finish;
    fetchMock.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    fireEvent.submit(container.querySelector('form'));

    click('Courses');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit CS 1' }));
    await screen.findByRole('heading', { name: 'Edit course' });
    rename('CS 2');
    finish({
      ok: true,
      json: async () => ({ ...UNREVIEWED, courseId: 'bio', name: 'BIO 110' }),
    });
    await new Promise((resolve) => setTimeout(resolve));
    expect(nameField().value).toBe('CS 2');
  });

  // Holds back the next answer until the returned function is called with it.
  function holdNextAnswer(fetchMock) {
    let answer;
    fetchMock.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    return async (body) => {
      answer({ ok: true, status: 200, json: async () => body });
      await new Promise((resolve) => setTimeout(resolve));
    };
  }

  it('keeps edits in a reopened editor when the first review save finishes late', async () => {
    const fetchMock = stubCourse(UNREVIEWED);
    const openReview = async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Finish review of CS 1' }));
      await screen.findByRole('heading', { name: 'Review your course' });
    };
    render(<App />);
    await openReview();
    const answerSave = holdNextAnswer(fetchMock);
    click('Save and continue');
    click('Courses');
    await openReview();
    rename('CS 2');
    const sidebarLoads = () => fetchMock.mock.calls.filter(([url]) => url.includes('/courses?')).length;
    const before = sidebarLoads();
    await answerSave({ course: REVIEWED, plan: 'updated', warnings: { assessments: [], fix: null } });
    expect(nameField().value).toBe('CS 2');
    expect(sidebarLoads()).toBe(before + 1);
  });

  it('keeps a second syllabus being typed when the first upload finishes', async () => {
    const fetchMock = stubCourse(null);
    const { container } = render(<App />);
    const typeSyllabus = (value) => {
      click('Paste text');
      fireEvent.change(container.querySelector('textarea'), { target: { value } });
    };
    await screen.findByRole('heading', { name: 'Add a Course' });
    typeSyllabus('Week 1: arrays');
    const answerUpload = holdNextAnswer(fetchMock);
    fireEvent.submit(container.querySelector('form'));
    click('Courses');
    click('Add course');
    typeSyllabus('Week 1: cells');
    await answerUpload(UNREVIEWED);
    expect(container.querySelector('textarea').value).toBe('Week 1: cells');
  });

  it('keeps unsaved edits when an import started earlier finishes', async () => {
    const fetchMock = stubCourse(REVIEWED);
    render(<App />);
    await screen.findByRole('button', { name: 'Edit CS 1' });
    click('Settings');
    const file = new File(['{}'], 'a.json');
    file.text = async () => '{}'; // jsdom doesn't implement it
    fireEvent.change(await screen.findByLabelText('Export file to import'), { target: { files: [file] } });
    const addButton = await screen.findByRole('button', { name: 'Add 1 course' });
    const answerImport = holdNextAnswer(fetchMock);
    fireEvent.click(addButton);
    click('Courses');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit CS 1' }));
    await screen.findByRole('heading', { name: 'Edit course' });
    rename('CS 2');
    await answerImport({ courseCount: 1, planned: true });
    expect(nameField().value).toBe('CS 2');
  });

  it('keeps the screen the student chose before the first one was decided', async () => {
    const fetchMock = stubCourse(REVIEWED);
    const serve = fetchMock.getMockImplementation();
    let answerSchedule;
    fetchMock.mockImplementation((url, options) =>
      url.endsWith('/schedule') && !answerSchedule
        ? new Promise((resolve) => { answerSchedule = resolve; })
        : serve(url, options));
    render(<App />);
    click('Courses');
    await screen.findByRole('button', { name: 'Edit CS 1' });
    answerSchedule({ ok: true, json: async () => ({}) });
    await new Promise((resolve) => setTimeout(resolve));
    screen.getByRole('heading', { name: 'Courses' });
  });

  const SUGGESTIONS = {
    fileNames: ['week5.pdf'],
    matched: [],
    matchedDates: [],
    modules: [],
    concepts: [{ module: 'm1', name: 'Memoization', difficulty: 4, alsoIn: null }],
    dates: [],
  };

  function startReading(fetchMock) {
    const answerRead = holdNextAnswer(fetchMock);
    click('Add files');
    const file = new File(['%PDF'], 'week5.pdf');
    fireEvent.change(screen.getByLabelText('PDF file'), { target: { files: [file] } });
    click('Read');
    return answerRead;
  }

  it('asks before leaving stops a read, and a late answer does not reach a reopened editor', async () => {
    const fetchMock = await openEditor();
    const answerRead = startReading(fetchMock);
    click('Courses');
    screen.getByText(PANEL);
    click('Discard changes');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit CS 1' }));
    await screen.findByRole('heading', { name: 'Edit course' });
    rename('CS 2');
    await act(() => answerRead(SUGGESTIONS));
    expect(screen.queryByText('From week5.pdf')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Add a file' })).toBeNull();
    expect(nameField().value).toBe('CS 2');
    expect(nameField().matches(':disabled')).toBe(false);
  });

  it('keeps reading, and keeps focus on the question, while the student decides', async () => {
    const fetchMock = await openEditor();
    const answerRead = startReading(fetchMock);
    click('Courses');
    const question = screen.getByRole('heading', { name: PANEL });
    await act(() => answerRead(SUGGESTIONS));
    screen.getByRole('heading', { name: 'From week5.pdf' });
    expect(document.activeElement).toBe(question);
    click('Keep editing');
    click('Add to draft');
    screen.getByDisplayValue('Memoization');
  });

  it('a read that fails while the student decides does not move focus either', async () => {
    const fetchMock = await openEditor();
    let fail;
    fetchMock.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    click('Add files');
    click('Paste text');
    fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'Week 5' } });
    click('Read');
    click('Courses');
    const question = screen.getByRole('heading', { name: PANEL });
    await act(async () => { fail(new TypeError('Failed to fetch')); });
    await screen.findByText(/^Can't reach StudyOS/);
    expect(document.activeElement).toBe(question);
  });
});
