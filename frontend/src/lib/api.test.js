import { describe, it, expect, vi, afterEach } from 'vitest';
import { requestJSON } from './api';

afterEach(() => vi.unstubAllGlobals());

const fetchRejects = (error) => vi.stubGlobal('fetch', vi.fn().mockRejectedValue(error));

describe('requestJSON', () => {
  it('says what to check when the server cannot be reached', async () => {
    fetchRejects(new TypeError('Failed to fetch'));
    await expect(requestJSON('/data', undefined, 'Failed to load.'))
      .rejects.toThrow("Can't reach StudyOS. Check that it is running, then try again.");
  });

  it('passes a cancelled request on unchanged', async () => {
    const cancelled = new DOMException('Cancelled', 'AbortError');
    fetchRejects(cancelled);
    await expect(requestJSON('/data', undefined, 'Failed to load.')).rejects.toBe(cancelled);
  });

  // The connection can drop after the headers arrive.
  const bodyFails = (ok, error) => vi.stubGlobal('fetch', vi.fn(async () => ({
    ok, status: ok ? 200 : 502, json: async () => { throw error; },
  })));

  it('does not take a broken answer for a success', async () => {
    bodyFails(true, new TypeError('network error'));
    await expect(requestJSON('/data', undefined, 'Failed to load.')).rejects.toThrow("Can't reach StudyOS.");
  });

  it('passes on a request cancelled while its answer arrived', async () => {
    const cancelled = new DOMException('Cancelled', 'AbortError');
    bodyFails(true, cancelled);
    await expect(requestJSON('/data', undefined, 'Failed to load.')).rejects.toBe(cancelled);
    bodyFails(false, cancelled);
    await expect(requestJSON('/data', undefined, 'Failed to load.')).rejects.toBe(cancelled);
  });

  it('falls back when an error has no readable body', async () => {
    bodyFails(false, new SyntaxError('Unexpected token <'));
    await expect(requestJSON('/data', undefined, 'Failed to load.'))
      .rejects.toMatchObject({ message: 'Failed to load.', status: 502 });
  });

  it('throws the message and status the server sent', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false, status: 409, json: async () => ({ error: 'Changed.' }),
    })));
    await expect(requestJSON('/data', undefined, 'Failed to load.'))
      .rejects.toMatchObject({ message: 'Changed.', status: 409 });
  });
});
