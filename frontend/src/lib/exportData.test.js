// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { downloadExport } from './exportData';
import { API_BASE } from './api';
import { localToday } from './today';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function stubDownload() {
  const saved = {};
  URL.createObjectURL = vi.fn((blob) => {
    saved.blob = blob;
    return 'blob:export';
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() {
    saved.name = this.download;
    saved.href = this.href;
  });
  return saved;
}

describe('downloadExport', () => {
  it("saves the server's export under the browser's date", async () => {
    const file = { app: 'studyos', courses: [] };
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => file });
    vi.stubGlobal('fetch', fetch);
    const saved = stubDownload();

    await downloadExport();

    expect(fetch.mock.calls[0][0]).toBe(`${API_BASE}/data/export`);
    expect(saved.name).toBe(`studyos-${localToday()}.json`);
    expect(saved.href).toBe('blob:export');
    expect(saved.blob.type).toBe('application/json');
    expect(saved.blob.size).toBe(JSON.stringify(file).length);
  });

  it('saves nothing when the server fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: 'Broken.' }) }));
    const saved = stubDownload();
    await expect(downloadExport()).rejects.toThrow('Broken.');
    expect(saved).toEqual({});
  });
});
