// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';

function createCacheStore() {
  const stores = new Map();
  const open = vi.fn(async (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const map = stores.get(name);
    return {
      match: vi.fn(async (req) => map.get(typeof req === 'string' ? req : req.url) ?? undefined),
      put: vi.fn(async (req, res) => {
        map.set(typeof req === 'string' ? req : req.url, res);
      }),
      keys: async () => [...map.keys()],
      delete: async (key) => map.delete(key),
      addAll: vi.fn(async (urls) => {
        for (const u of urls) map.set(u, { url: u, ok: true, clone: () => ({ url: u, ok: true }) });
      }),
    };
  });
  return {
    stores,
    open,
    keys: vi.fn(async () => [...stores.keys()]),
    delete: vi.fn(async (k) => stores.delete(k)),
  };
}

function loadServiceWorker(cachesMock, fetchMock) {
  const listeners = new Map();
  const selfMock = {
    location: { origin: 'http://localhost:3000' },
    addEventListener: (type, fn) => listeners.set(type, fn),
    skipWaiting: vi.fn(async () => {}),
    clients: { claim: vi.fn(async () => {}) },
  };
  const swSource = fs.readFileSync(path.resolve('public/sw.js'), 'utf8');
  const fn = new Function('self', 'caches', 'fetch', 'Response', swSource);
  fn(selfMock, cachesMock, fetchMock, { error: () => ({ ok: false, status: 500, isError: true }) });
  return { selfMock, listeners };
}

function makeFetchEvent(url, { method = 'GET', mode = 'cors' } = {}) {
  let promise;
  const event = {
    request: { url, method, mode },
    respondWith: vi.fn((p) => {
      promise = p;
    }),
    waitUntil: vi.fn(),
  };
  return { event, getResult: () => promise };
}

describe('service worker (public/sw.js)', () => {
  let cachesMock;
  let fetchMock;

  beforeEach(() => {
    cachesMock = createCacheStore();
    fetchMock = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('pre-caches shell on install and activates immediately', async () => {
    const { selfMock, listeners } = loadServiceWorker(cachesMock, fetchMock);
    let installPromise;
    listeners.get('install')({ waitUntil: (p) => { installPromise = p; } });
    await installPromise;
    expect(selfMock.skipWaiting).toHaveBeenCalledTimes(1);
    expect(cachesMock.stores.get('studyos-shell-v1').has('/index.html')).toBe(true);

    // Add an obsolete cache to verify cleanup on activate.
    cachesMock.stores.set('studyos-shell-v0', new Map());
    let activatePromise;
    listeners.get('activate')({ waitUntil: (p) => { activatePromise = p; } });
    await activatePromise;
    expect(cachesMock.stores.has('studyos-shell-v0')).toBe(false);
    expect(selfMock.clients.claim).toHaveBeenCalledTimes(1);
  });

  it('serves navigations network-first and falls back to cached shell when offline', async () => {
    const { listeners } = loadServiceWorker(cachesMock, fetchMock);
    let installPromise;
    listeners.get('install')({ waitUntil: (p) => { installPromise = p; } });
    await installPromise;

    const freshHtml = { ok: true, text: 'new shell', clone: () => ({ ok: true, text: 'new shell' }) };
    fetchMock.mockResolvedValueOnce(freshHtml);

    const online = makeFetchEvent('http://localhost:3000/', { mode: 'navigate' });
    listeners.get('fetch')(online.event);
    expect(await online.getResult()).toBe(freshHtml);
    expect(cachesMock.stores.get('studyos-shell-v1').get('/index.html').text).toBe('new shell');

    fetchMock.mockRejectedValueOnce(new Error('offline'));
    const offline = makeFetchEvent('http://localhost:3000/', { mode: 'navigate' });
    listeners.get('fetch')(offline.event);
    const fallback = await offline.getResult();
    expect(fallback.text).toBe('new shell');
  });

  it("doesn't keep another page as the app", async () => {
    const { listeners } = loadServiceWorker(cachesMock, fetchMock);
    fetchMock.mockResolvedValueOnce({ ok: true, clone: () => ({ text: 'licenses' }) });
    const page = makeFetchEvent('http://localhost:3000/third-party-licenses.txt', { mode: 'navigate' });
    listeners.get('fetch')(page.event);
    await page.getResult();
    expect(cachesMock.stores.has('studyos-shell-v1')).toBe(false);
  });

  it('drops the oldest assets', async () => {
    const { listeners } = loadServiceWorker(cachesMock, fetchMock);
    fetchMock.mockImplementation(async () => ({ ok: true, clone: () => ({}) }));
    for (let i = 0; i < 45; i += 1) {
      const asset = makeFetchEvent(`http://localhost:3000/assets/${i}.js`);
      listeners.get('fetch')(asset.event);
      await asset.getResult();
      await asset.event.waitUntil.mock.calls[0][0];
    }
    const kept = [...cachesMock.stores.get('studyos-assets-v1').keys()];
    expect(kept).toHaveLength(40);
    expect(kept.at(-1)).toMatch(/44\.js$/);
  });

  it('serves hashed /assets/ cache-first', async () => {
    const { listeners } = loadServiceWorker(cachesMock, fetchMock);
    const assetRes = { ok: true, body: 'js', clone: () => ({ ok: true, body: 'js' }) };
    fetchMock.mockResolvedValueOnce(assetRes);

    const first = makeFetchEvent('http://localhost:3000/assets/index-abc123.js');
    listeners.get('fetch')(first.event);
    expect(await first.getResult()).toBe(assetRes);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const second = makeFetchEvent('http://localhost:3000/assets/index-abc123.js');
    listeners.get('fetch')(second.event);
    await second.getResult();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never intercepts API routes, cross-origin requests, sw.js or manifest', () => {
    const { listeners } = loadServiceWorker(cachesMock, fetchMock);
    const onFetch = listeners.get('fetch');

    const cases = [
      makeFetchEvent('http://localhost:3001/schedule'),
      makeFetchEvent('http://localhost:3000/schedule'),
      makeFetchEvent('http://localhost:3000/calendar/studyos.ics', { mode: 'navigate' }),
      makeFetchEvent('http://localhost:3000/sw.js'),
      makeFetchEvent('http://localhost:3000/manifest.webmanifest'),
    ];
    for (const c of cases) {
      onFetch(c.event);
      expect(c.event.respondWith).not.toHaveBeenCalled();
    }
  });
});

describe('manifest and nginx config', () => {
  it('declares SVG, PNG 192, PNG 512, and maskable PNG icons that exist in public/', () => {
    const manifest = JSON.parse(fs.readFileSync(path.resolve('public/manifest.webmanifest'), 'utf8'));
    expect(manifest.name).toBe('StudyOS');
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ src: '/favicon.svg', type: 'image/svg+xml' }),
        expect.objectContaining({ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }),
        expect.objectContaining({ src: '/icon-512.png', sizes: '512x512', type: 'image/png' }),
        expect.objectContaining({ src: '/icon-maskable-512.png', sizes: '512x512', purpose: 'maskable' }),
      ])
    );
    for (const icon of manifest.icons) {
      const filePath = path.resolve('public', icon.src.replace(/^\//, ''));
      expect(fs.existsSync(filePath)).toBe(true);
    }
  });

  it('configures nginx not to cache sw.js or manifest.webmanifest', () => {
    const conf = fs.readFileSync(path.resolve('nginx.conf'), 'utf8');
    expect(conf).toMatch(/location\s*=\s*\/sw\.js[\s\S]*?no-cache/);
    expect(conf).toMatch(/location\s*=\s*\/manifest\.webmanifest[\s\S]*?no-cache/);
  });
});
