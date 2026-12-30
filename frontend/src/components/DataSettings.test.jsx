// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import DataSettings from './DataSettings';
import GradeCard, { forgetGradeDrafts } from './GradeCard';
import { API_BASE } from '../lib/api';
import { downloadExport } from '../lib/exportData';
import { localToday } from '../lib/today';

vi.mock('../lib/exportData', () => ({ downloadExport: vi.fn() }));

const STORAGE = {
  folder: '/Users/sam/StudyOS/backend/data',
  inDocker: false,
  files: [
    { name: 'studyos.db', bytes: 122880 },
    { name: 'settings.json', bytes: 310 },
  ],
  counts: { courses: 3, concepts: 84, finished: 31 },
  environmentKeys: [],
};

const course = (id, name, status) => ({ id, name, conceptCount: 20, finishedCount: 4, status });
const PREVIEW = {
  exportedAt: '2026-12-12T12:00:00.000Z',
  hasPreferences: true,
  courses: [
    course('bio', 'BIO 110', 'new'),
    course('cs', 'CS 101', 'same_name'),
    course('math', 'MATH 200', 'already_here'),
  ],
};
const BACKUP = { app: 'studyos', formatVersion: 1, courses: [] };

let replies; // what each route answers; a test overrides the ones it needs
let mockFetch;

function reply(route, body, ok = true) {
  replies[route] = { ok, json: async () => body };
}

beforeEach(() => {
  replies = {};
  reply('GET /data', STORAGE);
  reply('POST /data/import/preview', PREVIEW);
  reply('POST /data/import', { courseCount: 1, planned: true });
  reply('DELETE /data', { ok: true });
  mockFetch = vi.fn(async (url, options) => replies[`${options?.method ?? 'GET'} ${url.slice(API_BASE.length)}`]);
  vi.stubGlobal('fetch', mockFetch);
  downloadExport.mockReset().mockResolvedValue();
});
afterEach(() => {
  cleanup();
  forgetGradeDrafts();
  vi.unstubAllGlobals();
});

const button = (name) => screen.getByRole('button', { name });
const click = (name) => fireEvent.click(button(name));
const checkbox = (name) => screen.getByRole('checkbox', { name });
const radio = (name) => screen.getByRole('radio', { name });
const bodyOf = (path) =>
  JSON.parse(mockFetch.mock.calls.find(([url]) => url === `${API_BASE}${path}`)[1].body);
const callsWithBody = () => mockFetch.mock.calls.filter(([, options]) => options?.body);

async function renderData(props) {
  render(<DataSettings {...props} />);
  await screen.findByText(/Stored on this computer/);
}

function pickFile(contents = JSON.stringify(BACKUP), name = 'studyos-2026-12-12.json') {
  const file = new File([contents], name, { type: 'application/json' });
  file.text = async () => contents; // jsdom doesn't implement it
  fireEvent.change(screen.getByLabelText('Export file to import'), { target: { files: [file] } });
}

async function openImport(props) {
  await renderData(props);
  pickFile();
  await screen.findByRole('heading', { name: /studyos-2026-12-12\.json/ });
}

async function openDelete(props) {
  await renderData(props);
  click('Delete everything');
}

const typeConfirmation = (value) =>
  fireEvent.change(screen.getByLabelText(/Type delete/), { target: { value } });

describe('what is stored', () => {
  it('shows the counts, files and folder', async () => {
    await renderData();
    screen.getByText('Stored on this computer: 3 courses, 84 topics, 31 finished');
    screen.getByText('studyos.db');
    screen.getByText('120 KB');
    screen.getByText(STORAGE.folder);
  });

  it('copies the folder path', async () => {
    const writeText = vi.fn().mockResolvedValue();
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await renderData();
    click('Copy folder path');
    await screen.findByText('Folder path copied.');
    expect(writeText).toHaveBeenCalledWith(STORAGE.folder);
  });

  it('says what to do when the browser refuses to copy', async () => {
    vi.stubGlobal('navigator', {});
    await renderData();
    click('Copy folder path');
    expect((await screen.findByRole('alert')).textContent).toMatch(/Select the path/);
  });

  it('explains the Docker volume instead of showing a path', async () => {
    reply('GET /data', { ...STORAGE, folder: '/app/data', inDocker: true });
    await renderData();
    screen.getByText('backend_data');
    screen.getByText('docker compose down -v');
    expect(screen.queryByText('/app/data')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Copy folder path' })).toBeNull();
  });

  it('can try again when it cannot be loaded', async () => {
    reply('GET /data', { error: 'Broken.' }, false);
    render(<DataSettings />);
    expect((await screen.findByRole('alert')).textContent).toBe('Broken.');
    reply('GET /data', STORAGE);
    click('Try again');
    await screen.findByText(/3 courses/);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('export', () => {
  it('downloads a copy and says so', async () => {
    await renderData();
    click('Export');
    await screen.findByText(/Export saved/);
    expect(downloadExport).toHaveBeenCalledTimes(1);
  });

  it('shows why it failed', async () => {
    downloadExport.mockRejectedValue(new Error('Failed to export your data.'));
    await renderData();
    click('Export');
    expect((await screen.findByRole('alert')).textContent).toBe('Failed to export your data.');
  });
});

describe('choosing a file', () => {
  it('sends the parsed file to be checked', async () => {
    await openImport();
    expect(bodyOf('/data/import/preview')).toEqual({ file: BACKUP });
    screen.getByText(/exported .*2026 · 3 courses/);
  });

  it('refuses a file that is not JSON without sending it', async () => {
    await renderData();
    pickFile('%PDF-1.7', 'syllabus.pdf');
    expect((await screen.findByRole('alert')).textContent).toBe("This isn't a StudyOS export.");
    expect(callsWithBody()).toEqual([]);
  });

  it('refuses a file over 10 MB without sending it', async () => {
    await renderData();
    pickFile(`"${'x'.repeat(10 * 1024 * 1024)}"`);
    expect((await screen.findByRole('alert')).textContent).toMatch(/10 MB/);
    expect(callsWithBody()).toEqual([]);
  });

  it('clears the error when another file is chosen', async () => {
    await renderData();
    pickFile('nope');
    await screen.findByRole('alert');
    pickFile();
    await screen.findByRole('heading', { name: /studyos-2026-12-12\.json/ });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('starts over when a second file replaces the first', async () => {
    await openImport();
    fireEvent.click(checkbox(/CS 101/));
    reply('POST /data/import/preview', { ...PREVIEW, courses: [course('art', 'ART 1', 'new'), course('cs', 'CS 101', 'same_name')] });
    pickFile(undefined, 'second.json');
    await screen.findByRole('heading', { name: /second\.json/ });
    expect(checkbox(/ART 1/).checked).toBe(true);
    expect(checkbox(/CS 101/).checked).toBe(false);
  });

  it('empties the input so the same file can be chosen again', async () => {
    await renderData();
    const input = screen.getByLabelText('Export file to import');
    const setValue = vi.fn();
    Object.defineProperty(input, 'value', { get: () => 'C:\\fakepath\\a.json', set: setValue });
    pickFile('nope');
    await screen.findByRole('alert');
    expect(setValue).toHaveBeenCalledWith('');
  });

  it('closes the old choices when the next file is refused', async () => {
    await openImport();
    pickFile('nope');
    await screen.findByRole('alert');
    expect(screen.queryByRole('radio')).toBeNull();
  });
});

describe('adding courses', () => {
  it('ticks only new courses and disables those already here', async () => {
    await openImport();
    expect(radio('Add courses to what I have').checked).toBe(true);
    expect(checkbox(/BIO 110/).checked).toBe(true);
    expect(checkbox(/CS 101.*You already have a course with this name/).checked).toBe(false);
    expect(checkbox(/MATH 200.*Already here/).disabled).toBe(true);
    expect(checkbox(/Include finished work/).checked).toBe(false);
  });

  it('sends the choices and reports the result', async () => {
    const onChanged = vi.fn();
    await openImport({ onChanged });
    click('Add 1 course');
    await screen.findByText('Added 1 course.');
    expect(bodyOf('/data/import')).toEqual({
      mode: 'add',
      file: BACKUP,
      courseIds: ['bio'],
      includeFinished: false,
      today: localToday(),
    });
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Finish setup' })).toBeNull();
  });

  it('sends changed choices', async () => {
    await openImport();
    fireEvent.click(checkbox(/CS 101/));
    fireEvent.click(checkbox(/Include finished work/));
    click('Add 2 courses');
    await waitFor(() =>
      expect(bodyOf('/data/import')).toMatchObject({ courseIds: ['bio', 'cs'], includeFinished: true })
    );
  });

  it('needs at least one course', async () => {
    await openImport();
    fireEvent.click(checkbox(/BIO 110/));
    expect(button('Add courses').disabled).toBe(true);
  });

  it('offers to finish setup when there is no plan yet', async () => {
    const onSetup = vi.fn();
    reply('POST /data/import', { courseCount: 1, planned: false });
    await openImport({ onSetup });
    click('Add 1 course');
    fireEvent.click(await screen.findByRole('button', { name: 'Finish setup' }));
    expect(onSetup).toHaveBeenCalledTimes(1);
  });

  it('keeps the choices open and shows the error when it fails', async () => {
    const onChanged = vi.fn();
    reply('POST /data/import', { error: '"BIO 110" is already here.' }, false);
    await openImport({ onChanged });
    click('Add 1 course');
    expect((await screen.findByRole('alert')).textContent).toBe('"BIO 110" is already here.');
    expect(checkbox(/BIO 110/).checked).toBe(true);
    expect(onChanged).not.toHaveBeenCalled();
  });
});

describe('replacing everything', () => {
  it.each(['before', 'after'])('forgets a grade save that fails %s replacement', async (when) => {
    const grades = (score) => ({
      courseId: 'math', courseName: 'MATH 200', target: 90,
      items: [{ id: 'g1', name: 'Final', score, weight: 100, maxScore: 100 }],
    });
    let fail;
    replies['PUT /grades/math'] = new Promise((resolve) => {
      fail = () => resolve({ ok: false, json: async () => ({ error: 'Could not save.' }) });
    });
    const first = render(<GradeCard course={grades(80)} />);
    fireEvent.change(screen.getByLabelText('Score for Final'), { target: { value: '55' } });
    first.unmount();
    if (when === 'before') await act(async () => fail());

    await openImport();
    fireEvent.click(radio('Replace everything'));
    click('Replace everything');
    await screen.findByText('Your data now matches the file: 1 course.');
    if (when === 'after') await act(async () => fail());

    const next = render(<GradeCard course={grades(99)} />);
    expect(screen.getByLabelText('Score for Final').value).toBe('99');
    next.unmount();
    expect(mockFetch.mock.calls.filter(([, options]) => options?.method === 'PUT')).toHaveLength(1);
  });

  it('says what is lost and sends only what replace needs', async () => {
    reply('POST /data/import', { courseCount: 3, planned: true });
    await openImport();
    screen.getByText(/Your 3 courses, plan, progress and study hours are replaced by the 3 courses in this file/);
    fireEvent.click(radio('Replace everything'));
    click('Export current data first');
    await waitFor(() => expect(button('Replace everything').disabled).toBe(false));
    expect(downloadExport).toHaveBeenCalledTimes(1);
    click('Replace everything');
    await screen.findByText('Your data now matches the file: 3 courses.');
    expect(bodyOf('/data/import')).toEqual({ mode: 'replace', file: BACKUP, today: localToday() });
  });

  it('says whose progress and hours it brings in, and how to avoid that', async () => {
    await openImport();
    screen.getByText(
      /brings in the file's finished work and study hours. If the file is someone else's, choose "Add courses", which leaves those out/
    );
  });

  // Enter on a radio or checkbox submits the form it is in. Replacing can't be
  // undone, so the choices must not be in one: only the button may start it.
  it('cannot be started by pressing Enter on a choice', async () => {
    await openImport();
    expect(checkbox(/BIO 110/).form).toBeNull();
    fireEvent.click(radio('Replace everything'));
    expect(radio('Replace everything').form).toBeNull();
    expect(button('Replace everything').form).toBeNull();
  });

  it('warns when the file has no study hours', async () => {
    reply('POST /data/import/preview', { ...PREVIEW, hasPreferences: false });
    await openImport();
    const text = screen.getByText(/no study days or hours/).textContent;
    expect(text).toContain("brings in the file's finished work. If");
  });
});

describe('importing when no courses are stored', () => {
  beforeEach(() => {
    reply('GET /data', { ...STORAGE, counts: { courses: 0, concepts: 0, finished: 0 } });
    reply('POST /data/import/preview', {
      ...PREVIEW,
      courses: [course('bio', 'BIO 110', 'new'), course('cs', 'CS 101', 'new')],
    });
  });

  it('starts on replace, since a backup is the likeliest file', async () => {
    await openImport();
    expect(radio('Replace everything').checked).toBe(true);
    screen.getByText(/StudyOS will hold the 2 courses in this file.*brings in the file's finished work/);
    click('Replace everything');
    await waitFor(() => expect(bodyOf('/data/import').mode).toBe('replace'));
  });

  it('can still add courses without the finished work', async () => {
    await openImport();
    fireEvent.click(radio('Add courses to what I have'));
    click('Add 2 courses');
    await waitFor(() =>
      expect(bodyOf('/data/import')).toMatchObject({ mode: 'add', includeFinished: false })
    );
  });
});

describe('deleting everything', () => {
  it('stays disabled until delete is typed', async () => {
    await openDelete();
    expect(button('Delete permanently').disabled).toBe(true);
    typeConfirmation('delet');
    expect(button('Delete permanently').disabled).toBe(true);
    typeConfirmation(' Delete ');
    expect(button('Delete permanently').disabled).toBe(false);
  });

  it('does nothing when Enter is pressed too early', async () => {
    await openDelete();
    fireEvent.submit(screen.getByLabelText(/Type delete/).closest('form'));
    expect(mockFetch.mock.calls.some(([, options]) => options?.method === 'DELETE')).toBe(false);
  });

  it('deletes and reports back', async () => {
    const onDeleted = vi.fn();
    await openDelete({ onDeleted });
    typeConfirmation('delete');
    click('Delete permanently');
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
  });

  it('names the keys it cannot delete', async () => {
    reply('GET /data', { ...STORAGE, environmentKeys: ['Gemini', 'OpenAI'] });
    await openDelete();
    screen.getByText(/Gemini, OpenAI/);
  });

  it('offers an export first', async () => {
    await openDelete();
    click('Export current data first');
    await screen.findByText(/Export saved/);
    expect(downloadExport).toHaveBeenCalledTimes(1);
  });

  it('shows the error and what is left when a file could not be removed', async () => {
    const onDeleted = vi.fn();
    const onChanged = vi.fn();
    await openDelete({ onDeleted, onChanged });
    typeConfirmation('delete');
    reply('DELETE /data', { error: "Couldn't remove settings.json." }, false);
    reply('GET /data', { ...STORAGE, counts: { courses: 0, concepts: 0, finished: 0 } });
    click('Delete permanently');
    expect((await screen.findByRole('alert')).textContent).toBe("Couldn't remove settings.json.");
    await screen.findByText(/0 courses, 0 topics, 0 finished/);
    expect(onDeleted).not.toHaveBeenCalled();
    expect(onChanged).toHaveBeenCalledTimes(1); // the courses may already be gone
    expect(button('Delete permanently').disabled).toBe(false);
  });
});

describe('focus', () => {
  it('moves into the import panel and back when cancelled', async () => {
    await openImport();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: /studyos-2026/ }));
    button('Cancel').focus();
    click('Cancel');
    expect(document.activeElement).toBe(button('Choose file'));
  });

  it('returns to the import button after an import', async () => {
    await openImport();
    button('Add 1 course').focus();
    click('Add 1 course');
    await screen.findByText('Added 1 course.');
    await waitFor(() => expect(document.activeElement).toBe(button('Choose file')));
  });

  it('moves into the delete panel and back when cancelled', async () => {
    await openDelete();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Delete everything?' }));
    expect(button('Delete everything').getAttribute('aria-expanded')).toBe('true');
    button('Cancel').focus();
    click('Cancel');
    expect(document.activeElement).toBe(button('Delete everything'));
  });
});
