// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import FileSuggestions from './FileSuggestions';
import { toDraft, updateModule } from '../lib/outline';

const DRAFT = toDraft({
  name: 'CS 1',
  modules: [
    { id: 'm1', name: 'Recursion', concepts: [{ id: 'c1', name: 'Asymptotic analysis', difficulty: 2 }] },
    { id: 'm2', name: 'Trees', concepts: [{ id: 'c2', name: 'Review', difficulty: 4 }] },
  ],
  dates: [
    { id: 'D1', type: 'midterm', date: '2026-02-10', description: 'Covers weeks 1–5', modules: ['m1'] },
    { id: 'D3', type: 'final', date: 'TBD', description: '', modules: ['m1', 'm2'] },
    { id: 'D4', type: 'quiz', date: null, description: 'Quiz 1', modules: ['m2'] },
  ],
  finishedIds: [],
});
const NOTHING = { fileNames: ['week5-slides.pdf'], matched: [], modules: [], concepts: [], dates: [], matchedDates: [] };
const topic = (name, fields) => ({ module: 'm1', name, difficulty: 4, alsoIn: null, ...fields });
const quiz4 = (fields) => ({
  kind: 'new', type: 'quiz', date: null, description: 'Quiz 4', modules: ['m1'], sameDayAs: null, ...fields,
});

afterEach(cleanup);

function open(parts, draft = DRAFT) {
  const props = { onAdd: vi.fn(), onDiscard: vi.fn() };
  render(<FileSuggestions suggestions={{ ...NOTHING, ...parts }} draft={draft} today="2026-01-05" {...props} />);
  return props;
}

const button = (name) => screen.getByRole('button', { name });
const click = (name) => fireEvent.click(button(name));
const box = (name) => screen.getByRole('checkbox', { name });
const group = (name) => within(screen.getByRole('group', { name }));
const added = ({ onAdd }) => { click('Add to draft'); return onAdd.mock.calls[0][0]; };

describe('topics', () => {
  const OTHER_NAME = 'Matched under another name. Check these:';

  it('keeps topics with the same name behind Show', () => {
    open({
      matched: [{ name: ' asymptotic  Analysis', concept: 'c1' }, { name: 'REVIEW', concept: 'c2' }],
      concepts: [topic('Memoization')],
    });
    screen.getByText('2 topics are already in your course. Nothing changes for them.');
    expect(screen.queryByText(OTHER_NAME)).toBeNull();
    expect(screen.queryByText(/→/)).toBeNull();
    click('Show matched topics');
    screen.getByText('"REVIEW" → Review');
    click('Hide matched topics');
    expect(screen.queryByText(/→/)).toBeNull();
  });

  it('always shows topics matched under another name, with the name in the draft', () => {
    open({
      matched: [{ name: 'Big-O', concept: 'c1' }, { name: 'Review', concept: 'c2' }],
      concepts: [topic('Memoization')],
    });
    screen.getByText('1 topic is already in your course. Nothing changes for it.');
    screen.getByText(OTHER_NAME);
    screen.getByText('"Big-O" → Asymptotic analysis');
    expect(screen.queryByText('"Review" → Review')).toBeNull();
    screen.getByText('If one of them is a different topic, type it in after you close this panel.');
  });

  it('says nothing about matches when there are none', () => {
    open({ concepts: [topic('Memoization')] });
    expect(screen.queryByText(/already in your course/)).toBeNull();
    expect(screen.queryByText(OTHER_NAME)).toBeNull();
  });

  it('ticks all new topics with one box, or each by itself', () => {
    const props = open({ concepts: [topic('Memoization'), topic('Call stack', { module: 'm2', difficulty: 2 })] });
    expect(box('2 new topics').checked).toBe(true);
    click('Show new topics');
    screen.getByText('Module 2, difficulty 2');
    fireEvent.click(box(/^Call stack/));
    expect(box('2 new topics').checked).toBe(false);
    expect(box('2 new topics').indeterminate).toBe(true);
    fireEvent.click(box('2 new topics'));
    expect(box(/^Call stack/).checked).toBe(true);
    fireEvent.click(box('2 new topics'));
    expect(button('Add to draft').disabled).toBe(true);
    fireEvent.click(box(/^Memoization/));
    expect(added(props).concepts).toEqual([true, false]);
  });

  it('asks about a name that another module has', () => {
    const props = open({ concepts: [topic('Memoization'), topic('Review', { alsoIn: 'm2' })] });
    box('1 new topic');
    const also = box(/^"Review" is also in Module 2\. Add it here too\?/);
    expect(also.checked).toBe(false);
    fireEvent.click(also);
    expect(added(props).concepts).toEqual([true, true]);
  });

  it('hides the topics of a new module that is unticked', () => {
    open({
      modules: [{ key: 'add-1', name: 'Graphs' }],
      concepts: [topic('Memoization'), topic('Paths', { module: 'add-1' })],
    });
    click('Show new topics');
    screen.getByText('New module Graphs, difficulty 4');
    fireEvent.click(box('New module: Graphs'));
    box('1 new topic');
    expect(screen.queryByText('Paths')).toBeNull();
  });
});

describe('dates', () => {
  it('keeps your date unless the one in the file is chosen', () => {
    const props = open({ dates: [{ kind: 'conflict', key: 'D1', date: '2027-02-17' }] });
    const midterm = group('Covers weeks 1–5');
    expect(midterm.getByLabelText('Keep Feb 10').checked).toBe(true);
    expect(button('Add to draft').disabled).toBe(true);
    fireEvent.click(midterm.getByLabelText('Use Feb 17, 2027 from this file'));
    expect(added(props).dates[0].use).toBe(true);
  });

  it('sets a missing date, asking for modules only when there are several', () => {
    const props = open({ dates: [
      { kind: 'fill', key: 'D3', date: '2026-05-08', modules: [] },
      { kind: 'fill', key: 'D4', date: '2026-03-01', modules: ['m2'] },
    ] });
    expect(group('final').getByLabelText('Set the date to May 8 (you have no date yet)').checked).toBe(true);
    expect(group('Quiz 1').getAllByRole('checkbox')).toHaveLength(1);
    screen.getByText('Choose a module for "final", or untick it.');
    expect(button('Add to draft').disabled).toBe(true);
    click('Choose all modules for final');
    expect(group('final').getByLabelText('1. Recursion').checked).toBe(true);
    expect(added(props).dates[0].modules).toEqual(['m1', 'm2']);
  });

  it('gives a module of one assessment to one date only', () => {
    open({ dates: [
      { kind: 'fill', key: 'D3', date: '2026-05-08', modules: ['m1'] },
      { kind: 'fill', key: 'D3', date: '2026-05-09', modules: ['m2'] },
    ] });
    const [first, second] = screen.getAllByRole('group', { name: 'final' }).map((el) => within(el));
    expect(first.getByLabelText('2. Trees').disabled).toBe(true);
    expect(second.getByLabelText('1. Recursion').disabled).toBe(true);
    fireEvent.click(second.getByLabelText(/^Set the date/));
    expect(first.getByLabelText('2. Trees').disabled).toBe(false);
  });

  it('a new date needs a module before it can be added', () => {
    open({ modules: [{ key: 'add-1', name: 'Graphs' }], dates: [quiz4({ modules: ['add-1'] })] });
    const quiz = group('Quiz 4');
    expect(quiz.getByLabelText('New quiz without a date').checked).toBe(true);
    expect(quiz.getByLabelText('Graphs (new)').checked).toBe(true);
    fireEvent.click(box('New module: Graphs'));
    screen.getByText('Choose a module for "Quiz 4", or untick it.');
    expect(button('Add to draft').disabled).toBe(true);
    fireEvent.click(quiz.getByLabelText('1. Recursion'));
    expect(button('Add to draft').disabled).toBe(false);
  });

  it('asks about a second assessment on the same day', () => {
    open({ dates: [quiz4({ type: 'midterm', description: 'Essay', date: '2026-02-10', sameDayAs: 'D1' })] });
    expect(group('Essay').getByLabelText(
      'You already have a midterm on Feb 10: Covers weeks 1–5. Add this one too?',
    ).checked).toBe(false);
    cleanup();
    open({ dates: [quiz4({ date: '2026-03-01' })] });
    expect(group('Quiz 4').getByLabelText('New quiz on Mar 1').checked).toBe(true);
  });

  it('numbers only kept modules', () => {
    open({ concepts: [topic('Tries', { module: 'm2' })] }, updateModule(DRAFT, 'm1', { removed: true }));
    click('Show new topics');
    screen.getByText('Module 1, difficulty 4');
  });
});

describe('what a date was matched to', () => {
  const note = (name) => group(name).queryByText(/^The file calls this/)?.textContent;

  it('is said where a suggested date has another name in the file', () => {
    open({ dates: [
      { kind: 'fill', key: 'D3', date: '2026-03-03', modules: ['m1'], type: 'quiz', description: 'Quiz 4', typeDiffers: true },
      { kind: 'conflict', key: 'D1', date: '2026-02-17', type: 'exam', description: '', typeDiffers: true },
      { kind: 'fill', key: 'D4', date: '2026-03-01', modules: ['m2'], type: 'quiz', description: 'QUIZ 1', typeDiffers: false },
    ] });
    expect(note('final')).toBe('The file calls this "Quiz 4" (quiz).');
    expect(group('final').getByLabelText(/^Set the date/).checked).toBe(false);
    expect(note('Covers weeks 1–5')).toBe('The file calls this an exam.');
    expect(note('Quiz 1')).toBeUndefined();
    cleanup();
    open({ dates: [{ kind: 'conflict', key: 'D1', date: '2026-02-17', type: null, description: 'Test 1', typeDiffers: false }] });
    expect(note('Covers weeks 1–5')).toBe('The file calls this "Test 1".');
  });

  it('is listed for dates that led to nothing, also when nothing is new', () => {
    open({ matchedDates: [
      { key: 'D1', type: 'quiz', date: null, description: 'Quiz 4' },
      { key: 'D3', type: 'quiz', date: null, description: '' },
      { key: 'D4', type: 'midterm', date: null, description: 'quiz 1' },
    ] });
    screen.getByText('Nothing new was found in week5-slides.pdf.');
    screen.getByText('Matched to a date with another name. Check these:');
    screen.getByText('"Quiz 4" → Covers weeks 1–5 (midterm), Feb 10');
    screen.getByText('"quiz" → final');
    screen.getByText('"quiz 1" (midterm) → Quiz 1 (quiz)'); // only the type tells them apart
    screen.getByText('If one of them is a different assessment, add it after you close this panel.');
    button('Close');
  });

  it('is not mentioned when there is nothing to check', () => {
    open({ concepts: [topic('Memoization')] });
    expect(screen.queryByText(/Matched to a date/)).toBeNull();
  });
});

describe('finishing', () => {
  it('offers only Close when nothing is new', () => {
    const { onDiscard } = open({ matched: [{ name: 'Big-O', concept: 'c1' }] });
    screen.getByText('Nothing new was found in week5-slides.pdf.');
    screen.getByText('"Big-O" → Asymptotic analysis');
    expect(screen.queryByRole('button', { name: 'Add to draft' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull();
    click('Close');
    expect(onDiscard).toHaveBeenCalled();
  });

  it('can be discarded', () => {
    const { onAdd, onDiscard } = open({ concepts: [topic('Memoization')] });
    click('Discard');
    expect(onDiscard).toHaveBeenCalled();
    expect(onAdd).not.toHaveBeenCalled();
  });
});
