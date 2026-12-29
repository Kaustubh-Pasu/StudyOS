// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { localToday } from '../lib/today';
import CardEditor from './CardEditor';

const CARD = { id: 'one', front: 'What is an array?', back: 'An ordered collection.' };

function reply(body, ok = true) {
  return { ok, json: async () => body };
}

function type(name, value) {
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
}

function click(name) {
  fireEvent.click(screen.getByRole('button', { name }));
}

beforeEach(() => vi.stubGlobal('fetch', vi.fn()));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('recovers from load and save errors without losing the question or answer', async () => {
  fetch.mockResolvedValueOnce(reply({ error: 'Not loaded' }, false))
    .mockResolvedValueOnce(reply([]))
    .mockResolvedValueOnce(reply({ error: 'Not saved' }, false))
    .mockResolvedValueOnce(reply([CARD]));
  render(<CardEditor conceptId="arrays" />);
  await screen.findByText('Not loaded');
  click('Try again');
  await screen.findByText(/Add your own questions/);
  expect(fetch.mock.calls[0][0]).toMatch(/cards\?conceptId=arrays$/);
  click('Add card');
  expect(document.activeElement).toBe(screen.getByLabelText('Question'));
  type('Question', CARD.front);
  type('Answer', '  ');
  expect(screen.getByText('Save card').disabled).toBe(true);
  type('Answer', CARD.back);
  click('Save card');
  await screen.findByText('Not saved');
  expect(screen.getByLabelText('Question').value).toBe(CARD.front);
  expect(screen.getByLabelText('Answer').value).toBe(CARD.back);
  click('Save card');
  await screen.findByText(CARD.back);
  const [url, options] = fetch.mock.calls[3];
  expect(url).toMatch(/\/cards$/);
  expect(options.method).toBe('POST');
  expect(JSON.parse(options.body)).toEqual({
    conceptId: 'arrays', today: localToday(), cards: [{ front: CARD.front, back: CARD.back }],
  });
  expect(document.activeElement).toBe(screen.getByText('Add card'));
});

it('keeps an edit while suggested cards arrive and saves only the two sides', async () => {
  const other = { id: 'two', front: 'First index?', back: 'Zero' };
  fetch.mockResolvedValueOnce(reply([CARD]))
    .mockResolvedValueOnce(reply([CARD, other]))
    .mockResolvedValueOnce(reply({ ...CARD, back: 'Ordered values' }));
  const { rerender } = render(<CardEditor conceptId="arrays" refreshKey={0} />);
  await screen.findByText(CARD.front);
  click(/Edit/);
  type('Answer', 'Ordered values');
  rerender(<CardEditor conceptId="arrays" refreshKey={1} />);
  await screen.findByText(other.front);
  expect(screen.getByLabelText('Answer').value).toBe('Ordered values');
  click('Save card');
  await screen.findByText('Ordered values');
  expect(fetch.mock.calls[2][0]).toMatch(/cards\/one$/);
  expect(fetch.mock.calls[2][1].method).toBe('PATCH');
  expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ front: CARD.front, back: 'Ordered values' });
  expect(screen.getByText(other.back)).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: /Edit "What/ }));
});

it('asks before deleting and keeps the card and confirmation after a failure', async () => {
  fetch.mockResolvedValueOnce(reply([CARD]))
    .mockResolvedValueOnce(reply({ error: 'Could not delete' }, false))
    .mockResolvedValueOnce(reply({ ok: true }));
  render(<CardEditor conceptId="arrays" />);
  await screen.findByText(CARD.front);
  click(/Delete/);
  click('Cancel');
  expect(fetch).toHaveBeenCalledTimes(1);
  click(/Delete/);
  click('Delete card');
  await screen.findByText('Could not delete');
  expect(screen.getByText(CARD.back)).toBeTruthy();
  click('Delete card');
  await waitFor(() => expect(screen.queryByText(CARD.back)).toBeNull());
  expect(fetch.mock.calls[2][0]).toMatch(/cards\/one$/);
  expect(fetch.mock.calls[2][1].method).toBe('DELETE');
});

it('ignores a late list from the previous topic', async () => {
  let resolve;
  fetch.mockReturnValueOnce(new Promise((done) => { resolve = done; }))
    .mockResolvedValueOnce(reply([]));
  const { rerender } = render(<CardEditor conceptId="arrays" />);
  rerender(<CardEditor conceptId="trees" />);
  await screen.findByText(/Add your own questions/);
  resolve(reply([CARD]));
  await waitFor(() => expect(screen.queryByText(CARD.front)).toBeNull());
});
