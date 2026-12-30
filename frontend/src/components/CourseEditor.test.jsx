// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';
import CourseEditor from './CourseEditor';
import { localToday } from '../lib/today';

vi.mock('../lib/today', () => ({ localToday: vi.fn() }));

const CONFLICT =
  'This course was changed somewhere else. Load the latest version and make your changes again.';
const UPDATED = { plan: 'updated', warnings: { assessments: [], fix: null } };

function makeCourse(overrides = {}) {
  return {
    id: 'cs-1',
    courseId: 'cs-1',
    name: 'CS 1',
    confirmedAt: '2026-07-02T18:05:00.000Z',
    version: 'v1',
    modules: [
      { id: 'm1', name: 'Arrays', concepts: [
        { id: 'c1', name: 'Sorting', difficulty: 3 },
        { id: 'c3', name: 'Searching', difficulty: 2 },
      ] },
      { id: 'm2', name: 'Trees', concepts: [{ id: 'c2', name: 'Heaps', difficulty: 4 }] },
    ],
    dates: [{ id: 'D1', type: 'final', date: '2027-05-08', description: '', modules: ['m1', 'm2'] }],
    finishedIds: ['c1'],
    files: [],
    ...overrides,
  };
}

const undatedQuiz = (fields) => ({
  id: 'D1', type: 'quiz', date: null, description: 'Quiz 1', modules: ['m1', 'm2'], ...fields,
});

let fetchMock;

beforeEach(() => {
  localToday.mockReturnValue('2026-12-13');
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ok = (body) => ({ ok: true, status: 200, json: async () => body });
const refuse = (status, error) => ({ ok: false, status, json: async () => ({ error }) });

// The next request is answered with `course`, as it would be after a save.
function answerSave({ course = makeCourse({ version: 'v2' }), ...result } = {}) {
  fetchMock.mockResolvedValueOnce(ok({ ...UPDATED, ...result, course }));
}

function open(course = makeCourse()) {
  const props = { onSaved: vi.fn(), onClose: vi.fn(), onDirtyChange: vi.fn(), onSetup: vi.fn() };
  render(<CourseEditor course={course} {...props} />);
  return props;
}

const button = (name) => screen.getByRole('button', { name });
const click = (name) => fireEvent.click(button(name));
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => click('Save and update plan');
const sentBody = () => JSON.parse(fetchMock.mock.calls[0][1].body);

async function savedBody() {
  answerSave();
  save();
  await screen.findByText('Saved. Your plan was updated.');
  return sentBody();
}

describe('editing', () => {
  it('sends one date naming both modules when a shared final moves', async () => {
    open();
    type('Date of final', '2027-05-09');
    const body = await savedBody();

    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/courses\/cs-1\/outline$/);
    expect(options.method).toBe('PUT');
    expect(body).toMatchObject({ version: 'v1', today: '2026-12-13' });
    expect(body.dates).toEqual([
      { id: 'D1', type: 'final', date: '2027-05-09', description: '', modules: ['m1', 'm2'] },
    ]);
  });

  it('sends renames and a new difficulty', async () => {
    open();
    type('Course name', 'CS 2');
    type('Name of module 2', 'Forests');
    type('Name of topic 1 in module 2', 'Binary heaps');
    type('Difficulty of Binary heaps', '5');
    const body = await savedBody();
    expect(body.name).toBe('CS 2');
    expect(body.modules[1]).toEqual({
      id: 'm2', name: 'Forests', concepts: [{ id: 'c2', name: 'Binary heaps', difficulty: 5 }],
    });
  });

  it('sends topics and modules in their new places', async () => {
    open();
    click('Move Searching up');
    type('Move Sorting to another module', 'm2');
    click('Move module Trees up');
    const body = await savedBody();
    expect(body.modules.map((m) => [m.id, m.concepts.map((c) => c.id)])).toEqual([
      ['m2', ['c2', 'c1']],
      ['m1', ['c3']],
    ]);
  });

  it('adds a topic, a module and a date', async () => {
    open();
    click('Add a topic to Trees');
    expect(document.activeElement).toBe(screen.getByLabelText('Name of topic 2 in module 2'));
    type('Name of topic 2 in module 2', 'Tries');
    click('+ Add a module');
    type('Name of module 3', 'Graphs');
    click('+ Add a date');
    type('Type of exam', 'quiz');
    type('Date of quiz', '2027-02-03');
    fireEvent.click(within(screen.getByRole('group', { name: 'Modules for quiz' })).getByLabelText('3. Graphs'));
    const body = await savedBody();
    expect(body.modules[1].concepts[1]).toEqual({ key: 'new-1', name: 'Tries', difficulty: 3 });
    expect(body.modules[2]).toEqual({ key: 'new-2', name: 'Graphs', concepts: [] });
    expect(body.dates).toEqual([
      expect.objectContaining({ id: 'D1', modules: ['m1', 'm2', 'new-2'] }),
      { key: 'new-3', type: 'quiz', date: '2027-02-03', description: '', modules: ['new-2'] },
    ]);
  });

  it('marks finished topics only', () => {
    open();
    expect(screen.getAllByText('Finished')).toHaveLength(1);
    const row = screen.getByLabelText('Name of topic 1 in module 1').closest('li');
    within(row).getByText('✓');
  });

  it('keeps keyboard focus on a topic that moves', () => {
    open();
    click('Move Searching up');
    expect(document.activeElement).toBe(button('Move Searching down')); // it is now first
    type('Move Searching to another module', 'm2');
    expect(document.activeElement).toBe(screen.getByLabelText('Move Searching to another module'));
  });

  it('shows an unusual type and a missing one', () => {
    open(makeCourse({ dates: [
      undatedQuiz({ type: 'lab report', description: 'Lab' }),
      undatedQuiz({ id: 'D2', type: null, description: 'Other' }),
    ] }));
    expect(screen.getByLabelText('Type of Lab').value).toBe('lab report');
    expect(screen.getByLabelText('Type of Other').selectedOptions[0].textContent).toBe('No type');
  });
});

describe('notes', () => {
  it('explains a date without a real day, and one that has passed', () => {
    open(makeCourse({ dates: [
      undatedQuiz({ date: 'TBD' }),
      undatedQuiz({ id: 'D2', description: 'Quiz 2', date: '2025-10-02' }),
    ] }));
    screen.getByText('No date yet. The syllabus says "TBD".');
    screen.getByText('This date has passed. Is the year right?');
    expect(
      screen.getAllByText('No upcoming date covers this module, so its topics are planned last.'),
    ).toHaveLength(2);
  });

  it('says when a module has no topics', () => {
    open(makeCourse({ modules: [{ id: 'm1', name: 'Arrays', concepts: [] }], dates: [], finishedIds: [] }));
    screen.getByText('No topics yet. Add a file, or type them in.');
  });
});

describe('the files of a course', () => {
  it('lists their names and the day each was added', () => {
    open(makeCourse({ files: [
      { name: 'syllabus.pdf', addedAt: new Date(2025, 11, 1, 23, 30).toISOString() },
      { name: 'Pasted text', addedAt: new Date(2026, 8, 4, 0, 30).toISOString() },
    ] }));
    const files = screen.getByRole('list', { name: 'Files' });
    expect(within(files).getAllByRole('listitem').map((li) => li.textContent))
      .toEqual(['syllabus.pdf · Dec 1, 2025', 'Pasted text · Sep 4']);
  });

  it('shows nothing when there are none', () => {
    open();
    expect(screen.queryByRole('list', { name: 'Files' })).toBeNull();
  });
});

describe('modules without topics after an upload', () => {
  const emptied = (overrides) => makeCourse({
    confirmedAt: undefined,
    finishedIds: [],
    dates: [],
    modules: [
      { id: 'm1', name: 'Arrays', concepts: [] },
      { id: 'm2', name: 'Trees', concepts: [] },
      { id: 'm3', name: 'Graphs', concepts: [] },
      { id: 'm4', name: 'Sets', concepts: [{ id: 'c4', name: 'Union', difficulty: 2 }] },
    ],
    ...overrides,
  });
  const notice = () => screen.queryByText(/^No topics were found for/)?.textContent;

  it('are named until they have topics or are removed', () => {
    open(emptied());
    const end = '. Add a file that covers them, or type them in.';
    expect(notice()).toBe(`No topics were found for Arrays, Trees and Graphs${end}`);
    click('Remove module Graphs');
    expect(notice()).toBe(`No topics were found for Arrays and Trees${end}`);
    click('Add a topic to Arrays');
    expect(notice()).toBe('No topics were found for Trees. Add a file that covers it, or type them in.');
    click('Add a topic to Trees');
    expect(notice()).toBeUndefined();
  });

  it('are not named when the student added them, or on a later edit', () => {
    open(emptied({ modules: [] }));
    click('+ Add a module');
    expect(notice()).toBeUndefined();
    cleanup();
    open(emptied({ confirmedAt: '2026-07-02T18:05:00.000Z' }));
    expect(notice()).toBeUndefined();
  });
});

describe('removing', () => {
  it('asks before deleting a finished topic, and Go back sends nothing', async () => {
    open();
    click('Remove topic Sorting');
    save();
    const heading = screen.getByRole('heading', { name: 'Save these changes?' });
    expect(document.activeElement).toBe(heading);
    screen.getByText(/1 finished topic will be deleted, along with its progress: Sorting\. This can't be undone\./);
    click('Go back');
    expect(screen.queryByRole('heading', { name: 'Save these changes?' })).toBeNull();
    expect(document.activeElement).toBe(button('Save and update plan'));
    expect(fetchMock).not.toHaveBeenCalled();

    answerSave();
    save();
    click('Delete them and save');
    await screen.findByText('Saved. Your plan was updated.');
    expect(sentBody().removedConcepts).toEqual([{ id: 'c1', finished: true }]);
  });

  it('names a removed date before saving', async () => {
    open();
    click('Remove final');
    save();
    screen.getByText('1 date will be removed: final, May 8.');
    answerSave();
    click('Delete them and save');
    await screen.findByText('Saved. Your plan was updated.');
    expect(sentBody()).toMatchObject({ dates: [], removedDates: ['D1'] });
  });

  it('saves the removal of an unfinished topic at once', async () => {
    open();
    click('Remove topic Heaps');
    expect((await savedBody()).removedConcepts).toEqual([{ id: 'c2', finished: false }]);
  });

  it('brings a topic, a module and a date back with Undo', async () => {
    open();
    click('Remove topic Sorting');
    expect(screen.queryByLabelText('Name of topic 1 in module 1')).toBeNull();
    screen.getByText('Sorting');
    click('Undo removing topic Sorting');
    click('Remove module Trees');
    click('Undo removing module Trees');
    click('Remove final');
    click('Undo removing final');
    const body = await savedBody();
    expect(body.removedConcepts).toEqual([]);
    expect(body.removedDates).toEqual([]);
    expect(body.dates[0].modules).toEqual(['m1', 'm2']);
  });
});

describe('setting the date of a shared undated assessment', () => {
  const question = () => screen.queryByRole('group', { name: 'Which modules does "Quiz 1" on Feb 3 cover?' });

  it('asks which modules it is for and leaves the others undated', async () => {
    open(makeCourse({ dates: [undatedQuiz()] }));
    type('Date of Quiz 1', '2027-02-03');
    expect(button('Save and update plan').disabled).toBe(true);
    screen.getByText('Finish setting the date of "Quiz 1".');
    fireEvent.click(within(question()).getByLabelText('2. Trees'));
    click('Use for the ticked modules');
    expect(question()).toBeNull();
    expect((await savedBody()).dates).toEqual([
      undatedQuiz({ modules: ['m1'] }),
      { key: 'new-1', type: 'quiz', date: '2027-02-03', description: 'Quiz 1', modules: ['m2'] },
    ]);
  });

  it('can be used for all of them', async () => {
    open(makeCourse({ dates: [undatedQuiz()] }));
    type('Date of Quiz 1', '2027-02-03');
    click('Use for all 2 modules');
    expect((await savedBody()).dates).toEqual([undatedQuiz({ date: '2027-02-03' })]);
  });

  it('keeps the stored text when the new date is cleared again', () => {
    const { onDirtyChange } = open(makeCourse({ dates: [undatedQuiz({ date: 'TBD' })] }));
    type('Date of Quiz 1', '2027-02-03');
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    type('Date of Quiz 1', '');
    expect(question()).toBeNull();
    screen.getByText('No date yet. The syllabus says "TBD".');
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it('asks before removing a date that was split off from a stored one', () => {
    open(makeCourse({ dates: [undatedQuiz()] }));
    type('Date of Quiz 1', '2027-02-10');
    fireEvent.click(screen.getByLabelText('1. Arrays'));
    click('Use for the ticked modules');
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove Quiz 1' })[1]);
    save();
    screen.getByText('1 date will be removed: Quiz 1, Feb 10.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not ask while a year is half typed, or when changing a date that was set', async () => {
    open();
    type('Date of final', '0002-05-08');
    expect(screen.getByLabelText('Date of final').value).toBe('0002-05-08');
    expect(button('Save and update plan').disabled).toBe(true);
    type('Date of final', '2028-05-08');
    expect(screen.queryByText(/Which modules/)).toBeNull();
    expect((await savedBody()).dates[0]).toMatchObject({ id: 'D1', date: '2028-05-08', modules: ['m1', 'm2'] });
  });
});

describe('what blocks Save', () => {
  it('a date without a module', () => {
    open(makeCourse({ dates: [undatedQuiz({ modules: ['m1'] })] }));
    click('Remove module Arrays');
    screen.getByText('Choose a module for "Quiz 1", or remove it.');
    expect(button('Save and update plan').disabled).toBe(true);
    fireEvent.click(screen.getByLabelText('1. Trees')); // the list opens by itself
    expect(button('Save and update plan').disabled).toBe(false);
  });

  it('a blank name', () => {
    open();
    type('Name of topic 1 in module 2', ' ');
    screen.getByText('Every course, module and topic needs a name.');
    expect(button('Save and update plan').disabled).toBe(true);
  });
});

describe('saving', () => {
  it('sends one request when Save is clicked twice, and locks the screen meanwhile', async () => {
    let finish;
    fetchMock.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    open();
    type('Course name', 'CS 2');
    const saveButton = button('Save and update plan');
    fireEvent.click(saveButton);
    fireEvent.click(saveButton);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    for (const control of document.querySelectorAll('input, select, button')) {
      expect(control.matches(':disabled')).toBe(true);
    }
    finish(ok({ ...UPDATED, course: makeCourse({ name: 'CS 2', version: 'v2' }) }));
    await screen.findByText('Saved. Your plan was updated.');
    expect(screen.getByLabelText('Course name').matches(':disabled')).toBe(false);
  });

  it('sends the date at the moment of saving, also after midnight', async () => {
    open();
    type('Course name', 'CS 2');
    localToday.mockReturnValue('2026-12-14');
    expect((await savedBody()).today).toBe('2026-12-14');
  });

  it('shows why a save failed and keeps the edits', async () => {
    const { onSaved } = open();
    type('Course name', 'CS 2');
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    save();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe("Can't reach StudyOS. Check that it is running, then try again.");
    expect(screen.getByLabelText('Course name').value).toBe('CS 2');
    expect(onSaved).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Load the latest version' })).toBeNull();
  });

  it('says when the course was deleted somewhere else', async () => {
    open();
    fetchMock.mockResolvedValueOnce(refuse(404, 'Course not found.'));
    save();
    await screen.findByText('Course not found.');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('offers the latest version after a conflict and saves with it', async () => {
    open();
    type('Course name', 'CS 2');
    fetchMock.mockResolvedValueOnce(refuse(409, CONFLICT));
    save();
    await screen.findByText(CONFLICT);
    expect(screen.getByLabelText('Course name').value).toBe('CS 2');

    fetchMock.mockResolvedValueOnce(ok(makeCourse({ name: 'CS 101', version: 'v9' })));
    click('Load the latest version');
    await waitFor(() => expect(screen.getByLabelText('Course name').value).toBe('CS 101'));
    expect(fetchMock.mock.calls[1][0]).toMatch(/\/courses\/cs-1$/);
    expect(screen.queryByText(CONFLICT)).toBeNull();
    const message = screen.getByText('Latest version loaded.');
    expect(document.activeElement.contains(message)).toBe(true);
    expect(document.activeElement).not.toBe(document.body);

    answerSave();
    save();
    await screen.findByText('Saved. Your plan was updated.');
    expect(JSON.parse(fetchMock.mock.calls[2][1].body).version).toBe('v9');
  });

  it.each([
    ['updated', 'Saved. Your plan was updated.'],
    ['unchanged', 'Saved.'],
    ['needs_setup', 'Saved. Finish setup to plan this course.'],
  ])('reports the plan as %s', async (plan, message) => {
    const { onSetup } = open();
    answerSave({ plan });
    save();
    await screen.findByText(message);
    if (plan !== 'needs_setup') {
      expect(screen.queryByRole('button', { name: 'Finish setup' })).toBeNull();
      return;
    }
    click('Finish setup');
    expect(onSetup).toHaveBeenCalled();
  });

  it('shows the warnings that come back', async () => {
    open();
    const assessment = { courseId: 'cs-1', courseName: 'CS 1', type: 'final', date: '2027-05-08', conceptCount: 2 };
    answerSave({ warnings: { assessments: [assessment], fix: { action: 'increase_hours', dailyHours: 3 } } });
    save();
    await screen.findByText("2 topics won't fit before your CS 1 final May 8.");
  });

  it('reports unsaved changes until they are saved', async () => {
    const { onDirtyChange, onSaved } = open();
    expect(onDirtyChange).not.toHaveBeenCalledWith(true);
    type('Course name', 'CS 2');
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    const course = makeCourse({ name: 'CS 2', version: 'v2' });
    answerSave({ course });
    save();
    await screen.findByText('Saved. Your plan was updated.');
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(onSaved).toHaveBeenCalledWith(course, { firstReview: false });

    type('Course name', 'CS 3');
    expect(screen.queryByText('Saved. Your plan was updated.')).toBeNull();
  });

  it('says when the first review was saved', async () => {
    const { onSaved } = open(makeCourse({ confirmedAt: undefined }));
    answerSave();
    click('Save and continue');
    await waitFor(() =>
      expect(onSaved).toHaveBeenCalledWith(makeCourse({ version: 'v2' }), { firstReview: true }));
  });

  it('closes from Cancel', () => {
    const { onClose } = open();
    click('Cancel');
    expect(onClose).toHaveBeenCalled();
  });
});

describe('adding a file', () => {
  const SUGGESTIONS = {
    fileNames: ['week5-slides.pdf'],
    matched: [],
    matchedDates: [],
    modules: [],
    concepts: [{ module: 'm2', name: 'Tries', difficulty: 4, alsoIn: null }],
    dates: [],
  };
  const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve)); });
  const bodies = (path) => fetchMock.mock.calls.filter(([url]) => url.endsWith(path)).map(([, o]) => o.body);
  const readingText = /^Reading week5-slides\.pdf…/;

  // Starts a read and returns the function that answers it.
  function startRead() {
    let answer;
    fetchMock.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    click('Add files');
    const file = new File(['%PDF'], 'week5-slides.pdf');
    fireEvent.change(screen.getByLabelText('PDF file'), { target: { files: [file] } });
    click('Read');
    screen.getByText(readingText);
    return async (response) => { answer(response); await settle(); };
  }

  async function read(suggestions = SUGGESTIONS) {
    await startRead()(ok(suggestions));
    screen.getByRole('heading', { name: 'From week5-slides.pdf' });
  }

  it('sends the draft as it is now, with unsaved edits', async () => {
    open();
    type('Name of topic 1 in module 2', 'Binary heaps');
    await read();
    const outline = JSON.parse(bodies('/files/preview')[0].get('outline'));
    expect(outline.modules[1].concepts).toEqual([{ key: 'c2', name: 'Binary heaps' }]);
  });

  it('adds the chosen suggestions and sends them with the file name on save', async () => {
    const { onDirtyChange } = open();
    await read();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'From week5-slides.pdf' }));
    click('Add to draft');
    expect(document.activeElement).toBe(button('Add files'));
    expect(screen.queryByRole('heading', { name: 'From week5-slides.pdf' })).toBeNull();
    expect(screen.getByLabelText('Name of topic 2 in module 2').value).toBe('Tries');
    screen.getByText('from week5-slides.pdf');
    screen.getByText('week5-slides.pdf · not saved yet');
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);

    const course = makeCourse({ version: 'v2', files: [{ name: 'week5-slides.pdf', addedAt: '2026-12-13T18:00:00.000Z' }] });
    answerSave({ course });
    save();
    await screen.findByText('Saved. Your plan was updated.');
    const body = JSON.parse(bodies('/outline')[0]);
    expect(body.newFiles).toEqual(['week5-slides.pdf']);
    expect(body.modules[1].concepts[1]).toEqual({ key: 'new-1', name: 'Tries', difficulty: 4 });
    expect(screen.queryByText('from week5-slides.pdf')).toBeNull();
    expect(screen.queryByText(/not saved yet/)).toBeNull();
  });

  it('discard leaves the request body exactly as before the read', async () => {
    const { onDirtyChange } = open();
    await read();
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    click('Discard');
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(document.activeElement).toBe(button('Add files'));
    answerSave();
    save();
    await screen.findByText('Saved. Your plan was updated.');
    const { modules, dates } = makeCourse();
    expect(JSON.parse(bodies('/outline')[0])).toEqual({
      version: 'v1', today: '2026-12-13', name: 'CS 1', modules, dates,
      removedConcepts: [], removedDates: [], newFiles: [],
    });
  });

  it('a failed read keeps the draft and unlocks the editor', async () => {
    const { onDirtyChange } = open();
    await startRead()(refuse(502, 'The AI service is busy.'));
    screen.getByText('The AI service is busy.');
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(screen.getByLabelText('Course name').matches(':disabled')).toBe(false);
  });

  it.each([
    ['file', () => fireEvent.change(screen.getByLabelText('PDF file'), { target: { files: [new File(['%PDF'], 'a.pdf')] } })],
    ['text', () => type('Text', 'Week 5')],
  ])('does not save past a chosen %s that was not read', (_, choose) => {
    open();
    click('Add files');
    expect(button('Save and update plan').disabled).toBe(false);
    choose();
    screen.getByText('Read the file or close the panel first.');
    expect(button('Save and update plan').disabled).toBe(true);
    expect(screen.getByLabelText('Course name').matches(':disabled')).toBe(false);
    click('Close');
    expect(screen.queryByText('Read the file or close the panel first.')).toBeNull();
    expect(button('Save and update plan').disabled).toBe(false);
    click('Add files');
    expect(screen.getByLabelText('PDF file').files).toHaveLength(0);
    expect(screen.getByLabelText('Text').value).toBe('');
    expect(button('Save and update plan').disabled).toBe(false);
  });

  it('still asks for the file after a failed read, and not after its suggestions were added', async () => {
    open();
    await startRead()(refuse(502, 'The AI service is busy.'));
    screen.getByText('Read the file or close the panel first.');
    click('Close');
    await read();
    click('Add to draft');
    expect(button('Save and update plan').disabled).toBe(false);
  });

  it('locks the editor while reading and reviewing, but not Cancel', async () => {
    const { onDirtyChange, onClose } = open();
    fetchMock.mockResolvedValueOnce(refuse(409, CONFLICT));
    save();
    await screen.findByText(CONFLICT);
    const expectLocked = (reason) => {
      expect(screen.getByLabelText('Course name').matches(':disabled')).toBe(true);
      expect(button('Save and update plan').disabled).toBe(true);
      expect(button('Load the latest version').disabled).toBe(true);
      expect(button('Add files').disabled).toBe(true);
      expect(button('Cancel').disabled).toBe(false);
      screen.getByText(reason);
    };
    const answer = startRead();
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    expectLocked('Stop reading, or wait for the suggestions.');
    await answer(ok(SUGGESTIONS));
    expectLocked('Add or discard the suggestions first.');
    click('Cancel');
    expect(onClose).toHaveBeenCalled();
  });

  it('cannot start a read while a save is running', async () => {
    open();
    click('Add files');
    let finish;
    fetchMock.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    save();
    expect(button('Read').disabled).toBe(true);
    finish(ok({ ...UPDATED, course: makeCourse({ version: 'v2' }) }));
    await screen.findByText('Saved. Your plan was updated.');
    expect(button('Read').disabled).toBe(false);
  });

  it.each([
    ['changed', { date: '2027-05-08' }, { kind: 'conflict', key: 'D1', date: '2027-05-20' }, 'Use May 20, 2027 from this file'],
    ['missing', { date: null }, { kind: 'fill', key: 'D1', date: '2027-05-20', modules: ['m1', 'm2'] }, null],
  ])('using the file date replaces a half-typed one, where the date was %s', async (_, fields, date, choice) => {
    open(makeCourse({ dates: [{ id: 'D1', type: 'final', description: '', modules: ['m1', 'm2'], ...fields }] }));
    type('Date of final', '0002-05-09');
    await read({ ...SUGGESTIONS, concepts: [], dates: [date] });
    if (choice) fireEvent.click(screen.getByLabelText(choice));
    click('Add to draft');
    expect(screen.getByLabelText('Date of final').value).toBe('2027-05-20');
    expect((await savedOutline()).dates).toEqual([
      { id: 'D1', type: 'final', date: '2027-05-20', description: '', modules: ['m1', 'm2'] },
    ]);
  });

  async function savedOutline() {
    answerSave();
    save();
    await screen.findByText('Saved. Your plan was updated.');
    return JSON.parse(bodies('/outline')[0]);
  }

  it('keeps a half-typed date when the file only adds something else', async () => {
    open();
    type('Date of final', '0002-05-09');
    await read();
    click('Add to draft');
    expect(screen.getByLabelText('Date of final').value).toBe('0002-05-09');
    screen.getByText('Finish setting the date of "final".');
  });

  it('a save after midnight sends the new day', async () => {
    open();
    await read();
    click('Add to draft');
    localToday.mockReturnValue('2026-12-14');
    expect((await savedOutline()).today).toBe('2026-12-14');
  });

  it('nothing new leaves the draft clean and adds no file name', async () => {
    const { onDirtyChange } = open();
    await read({ ...SUGGESTIONS, concepts: [] });
    screen.getByText('Nothing new was found in week5-slides.pdf.');
    click('Close');
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(screen.queryByText(/not saved yet/)).toBeNull();
    expect(document.activeElement).toBe(button('Add files'));
  });

  it('closes without reading, back to its button', () => {
    open();
    click('Add files');
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Add a file' }));
    click('Close');
    expect(screen.queryByLabelText('PDF file')).toBeNull();
    expect(document.activeElement).toBe(button('Add files'));
  });
});
