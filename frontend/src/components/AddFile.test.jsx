// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import AddFile from './AddFile';
import { renameCourse, toDraft, toPreviewOutline, updateModule } from '../lib/outline';

const COURSE = {
  name: 'CS 1',
  modules: [{ id: 'm1', name: 'Arrays', concepts: [{ id: 'c1', name: 'Sorting', difficulty: 3 }] }],
  dates: [],
  finishedIds: [],
};
const UNREACHABLE = "Can't reach StudyOS. Check that it is running, then try again.";
const FILE = new File(['%PDF'], 'week5-slides.pdf', { type: 'application/pdf' });

let requests; // every read sent: { url, options, answer(body), fail(error), refuse(status, error) }

beforeEach(() => {
  requests = [];
  vi.stubGlobal('fetch', vi.fn((url, options) => new Promise((resolve, reject) => {
    requests.push({
      url,
      options,
      answer: (body) => resolve({ ok: true, status: 200, json: async () => body }),
      fail: reject,
      refuse: (status, error) => resolve({ ok: false, status, json: async () => ({ error }) }),
    });
  })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve)); });
const button = (name) => screen.getByRole('button', { name });
const click = (name) => fireEvent.click(button(name));
const choosePdf = () => fireEvent.change(screen.getByLabelText('PDF file'), { target: { files: [FILE] } });
const pasteText = (value) => {
  click('Paste text');
  fireEvent.change(screen.getByLabelText('Text'), { target: { value } });
};

function open(draft = toDraft(COURSE)) {
  const props = { courseId: 'cs 1', draft, onReading: vi.fn(), onChosen: vi.fn(), onSuggestions: vi.fn(), onClose: vi.fn() };
  const view = render(<AddFile {...props} />);
  return { ...props, ...view, rerenderWith: (changes) => view.rerender(<AddFile {...props} {...changes} />) };
}

describe('reading a file', () => {
  it('sends the PDF with the draft as it is at that moment', async () => {
    const { draft, rerenderWith, onReading, onSuggestions } = open();
    choosePdf();
    const edited = updateModule(renameCourse(draft, 'CS 2'), 'm1', { name: 'Lists' });
    rerenderWith({ draft: edited });
    click('Read');

    expect(requests[0].url).toMatch(/\/courses\/cs%201\/files\/preview$/);
    expect(requests[0].options.method).toBe('POST');
    const { body } = requests[0].options;
    expect([...body.keys()]).toEqual(['syllabus', 'outline']);
    expect(body.get('syllabus').name).toBe('week5-slides.pdf');
    expect(JSON.parse(body.get('outline'))).toEqual(toPreviewOutline(edited));
    expect(onReading).toHaveBeenLastCalledWith(true);
    screen.getByText('Reading week5-slides.pdf… This can take a few minutes with a local model.');
    expect(document.activeElement).toBe(button('Stop'));
    expect(screen.queryByRole('button', { name: 'Read' })).toBeNull();

    requests[0].answer({ fileNames: ['week5-slides.pdf'] });
    await settle();
    expect(onSuggestions).toHaveBeenCalledWith({ fileNames: ['week5-slides.pdf'] });
  });

  it('asks for a document first', () => {
    open();
    click('Read');
    expect(screen.getByRole('alert').textContent).toBe('Choose a PDF.');
    expect(requests).toHaveLength(0);
  });

  it('shows why it failed and keeps the text', async () => {
    const { onReading, onSuggestions } = open();
    pasteText('Week 5: heaps');
    click('Read');
    screen.getByText(/^Reading the pasted text…/);
    requests[0].refuse(502, 'The AI service is busy.');
    await settle();
    expect(screen.getByRole('alert').textContent).toBe('The AI service is busy.');
    expect(screen.getByLabelText('Text').value).toBe('Week 5: heaps');
    expect(onReading).toHaveBeenLastCalledWith(false);
    expect(onSuggestions).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button('Read'));

    click('Read');
    expect(screen.queryByRole('alert')).toBeNull();
    requests[1].fail(new TypeError('Failed to fetch'));
    await settle();
    expect(screen.getByRole('alert').textContent).toBe(UNREACHABLE);
  });

  it('cannot start while the course is being saved', () => {
    const { rerenderWith } = open();
    choosePdf();
    rerenderWith({ disabled: true });
    expect(button('Read').disabled).toBe(true);
    expect(button('Close').disabled).toBe(true);
  });
});

describe('stopping', () => {
  it('cancels the request, keeps the file and says nothing', async () => {
    const { onReading, onSuggestions } = open();
    choosePdf();
    click('Read');
    click('Stop');
    expect(requests[0].options.signal.aborted).toBe(true);
    expect(onReading).toHaveBeenLastCalledWith(false);
    expect(document.activeElement).toBe(button('Read'));
    requests[0].fail(new DOMException('Aborted', 'AbortError'));
    await settle();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(onSuggestions).not.toHaveBeenCalled();
    click('Read');
    expect(requests[1].options.body.get('syllabus').name).toBe('week5-slides.pdf');
  });

  it('ignores an answer that had already arrived', async () => {
    const { onSuggestions } = open();
    choosePdf();
    click('Read');
    requests[0].answer({ fileNames: ['a.pdf'] });
    click('Stop'); // in the same tick, before the answer is handled
    await settle();
    expect(onSuggestions).not.toHaveBeenCalled();
    button('Read');
  });

  it('a second read shows only the second answer', async () => {
    const { onSuggestions } = open();
    choosePdf();
    click('Read');
    click('Stop');
    click('Read');
    requests[0].answer({ fileNames: ['first'] });
    await settle();
    expect(onSuggestions).not.toHaveBeenCalled();
    button('Stop'); // the second read goes on
    requests[1].answer({ fileNames: ['second'] });
    await settle();
    expect(onSuggestions.mock.calls).toEqual([[{ fileNames: ['second'] }]]);
  });

  it('a late failure of a stopped read does not end the next one', async () => {
    const { onReading } = open();
    choosePdf();
    click('Read');
    click('Stop');
    click('Read');
    requests[0].refuse(500, 'Too late.');
    await settle();
    expect(screen.queryByRole('alert')).toBeNull();
    button('Stop');
    expect(onReading).toHaveBeenLastCalledWith(true);
  });

  it('leaving the screen cancels the request', async () => {
    const { unmount, onSuggestions } = open();
    choosePdf();
    click('Read');
    requests[0].answer({ fileNames: ['a.pdf'] });
    unmount();
    expect(requests[0].options.signal.aborted).toBe(true);
    await settle();
    expect(onSuggestions).not.toHaveBeenCalled();
  });
});
