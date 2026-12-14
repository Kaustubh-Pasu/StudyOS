const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const { useTempData } = require('./helpers/tempData');

const dataDir = useTempData();
const BACKEND_ROOT = path.join(__dirname, '..', '..');

let child = null;

afterEach(() => {
  if (child && child.exitCode === null) child.kill();
  child = null;
});

// A port nothing is listening on right now.
function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

// Starts the server and collects its output until `done(output)` is true or the
// process exits.
function startServer(port, done, env = {}) {
  return new Promise((resolve) => {
    const output = { stdout: '', stderr: '', code: null };
    child = spawn(process.execPath, ['src/index.js'], {
      cwd: BACKEND_ROOT,
      env: { ...process.env, DATA_DIR: dataDir(), PORT: String(port), HOST: '127.0.0.1', ...env },
    });
    const check = () => done(output) && resolve(output);
    child.stdout.on('data', (chunk) => { output.stdout += chunk; check(); });
    child.stderr.on('data', (chunk) => { output.stderr += chunk; check(); });
    child.on('exit', (code) => { output.code = code; resolve(output); });
  });
}

describe('server startup', () => {
  it('exits with code 1 and names the file when a course file cannot be read', async () => {
    const coursesDir = path.join(dataDir(), 'courses');
    fs.mkdirSync(coursesDir, { recursive: true });
    fs.writeFileSync(path.join(coursesDir, 'broken-course.json'), '{ not valid json');

    const output = await startServer(await freePort(), () => false);

    expect(output.code).toBe(1);
    expect(output.stderr).toContain('broken-course.json');
    expect(output.stdout).not.toContain('running on');
  });

  it('starts and answers /health when the data folder is empty', async () => {
    const port = await freePort();

    await startServer(port, (output) => output.stdout.includes('running on'));
    const res = await fetch(`http://127.0.0.1:${port}/health`);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  // Browsers send Origin for the page's own scripts. Behind a proxy that replaces the
  // Host header it looks unknown, and the app must still load to show the 403 message.
  it('sends the files of the page it serves whatever the Origin is', async () => {
    fs.writeFileSync(path.join(dataDir(), 'app.js'), '// the app');
    const port = await freePort();
    await startServer(port, (output) => output.stdout.includes('running on'), { FRONTEND_DIST: dataDir() });

    for (const method of ['GET', 'HEAD']) {
      const res = await fetch(`http://127.0.0.1:${port}/app.js`, {
        method,
        headers: { Origin: 'https://studyos.home' },
      });
      expect(res.status).toBe(200);
    }
  });

  describe('when running', () => {
    let port;

    beforeEach(async () => {
      port = await freePort();
      await startServer(port, (output) => output.stdout.includes('running on'));
    });

    // Uses http.request because fetch does not allow setting Host.
    function send(method, requestPath, headers = {}) {
      return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, method, path: requestPath, headers }, (res) => {
          let body = '';
          res.on('data', (chunk) => { body += chunk; });
          res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
        });
        req.on('error', reject);
        req.end();
      });
    }

    it('previews an export larger than the usual 100 KB limit', async () => {
      const modules = [{ name: 'x'.repeat(300 * 1024), assessments: [], concepts: [] }];
      const file = { app: 'studyos', formatVersion: 1, courses: [{ id: 'big', name: 'Big', modules }] };
      const res = await fetch(`http://127.0.0.1:${port}/data/import/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file }),
      });
      expect(res.status).toBe(200);
    });

    describe('saving a course outline', () => {
      const putOutline = (body) =>
        fetch(`http://127.0.0.1:${port}/courses/big/outline`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });

      it('reads one larger than the usual 100 KB limit', async () => {
        const res = await putOutline({ name: 'x'.repeat(300 * 1024) });
        expect(res.status).toBe(404); // read in full; there is just no such course
        expect(await res.json()).toEqual({ error: 'Course not found.' });
      });

      it('refuses one over 1 MB with a readable error', async () => {
        const res = await putOutline({ name: 'x'.repeat(1100 * 1024) });
        expect(res.status).toBe(413);
        expect(await res.json()).toEqual({ error: 'This course is too big to save.' });
      });

      it('is not open to another website', async () => {
        const res = await send('OPTIONS', '/courses/big/outline', {
          Origin: 'http://evil.example',
          'Access-Control-Request-Method': 'PUT',
        });
        expect(res.headers['access-control-allow-origin']).not.toBe('http://evil.example');
        expect(res.headers['access-control-allow-origin']).not.toBe('*');
      });
    });

    it.each([
      ['a file over 20 MB', 'syllabus', () => new Blob([Buffer.alloc(21 * 1024 * 1024)]),
        'This file is too big. The limit is 20 MB.'],
      ['an outline over 1 MB', 'outline', () => 'x'.repeat(1100 * 1024),
        'This course is too big to add files to.'],
    ])('refuses %s added to a course with a readable error', async (_what, field, content, error) => {
      const body = new FormData();
      body.append(field, content());
      const res = await fetch(`http://127.0.0.1:${port}/courses/big/files/preview`, { method: 'POST', body });
      expect(res.status).toBe(413);
      expect(await res.json()).toEqual({ error });
    });

    it('does not let another website delete the data', async () => {
      const res = await send('OPTIONS', '/data', {
        Origin: 'http://evil.example',
        'Access-Control-Request-Method': 'DELETE',
      });
      expect(res.headers['access-control-allow-origin']).not.toBe('http://evil.example');
      expect(res.headers['access-control-allow-origin']).not.toBe('*');
    });

    it.each([
      ['GET', '/data/export'],
      ['DELETE', '/data'],
      ['GET', '/courses'],
      ['GET', '/health'],
    ])('refuses %s %s sent to another host name', async (method, requestPath) => {
      const res = await send(method, requestPath, { Host: `evil.example:${port}` });
      expect(res.status).toBe(403);
      expect(JSON.parse(res.body)).toEqual({ error: expect.any(String) });
    });

    describe('asked by a page in the browser', () => {
      const OTHER_SITES = ['http://evil.example', 'null'];

      it.each([
        ['POST', '/upload'],
        ['POST', '/courses/big/files/preview'],
        ['PUT', '/courses/big/outline'],
        ['DELETE', '/courses/big'],
        ['POST', '/chat'],
        ['POST', '/schedule/generate'],
        ['PATCH', '/schedule/complete'],
        ['PUT', '/settings'],
        ['POST', '/settings/models'],
        ['POST', '/data/import/preview'],
        ['POST', '/data/import'],
        ['DELETE', '/data'],
        ['OPTIONS', '/data'],
      ])('refuses %s %s from another website', async (method, requestPath) => {
        for (const Origin of OTHER_SITES) {
          const res = await send(method, requestPath, { Origin });
          expect(res.status).toBe(403);
          expect(JSON.parse(res.body)).toEqual({ error: expect.stringContaining('FRONTEND_URL') });
        }
      });

      it.each([
        '/courses',
        '/courses/big',
        '/preferences',
        '/schedule',
        '/schedule/warnings',
        '/settings',
        '/data',
        '/data/export',
      ])('does not let another website read GET %s', async (requestPath) => {
        for (const Origin of OTHER_SITES) {
          const res = await send('GET', requestPath, { Origin });
          expect(res.headers).not.toHaveProperty('access-control-allow-origin');
        }
      });

      it('refuses another website before its file arrives', async () => {
        const req = http.request({
          host: '127.0.0.1',
          port,
          method: 'POST',
          path: '/upload',
          headers: {
            Origin: 'http://evil.example',
            'Content-Type': 'multipart/form-data; boundary=x',
            'Content-Length': 20 * 1024 * 1024,
          },
        });
        req.on('error', () => {}); // the request is dropped unfinished below
        req.flushHeaders(); // and nothing of the body is sent
        const status = await new Promise((resolve) => {
          req.on('response', (res) => resolve(res.statusCode));
          setTimeout(() => resolve('still waiting for the file'), 1000).unref();
        });
        req.destroy();
        expect(status).toBe(403);
      });

      it.each(['http://localhost:5173', 'http://localhost:3000'])('answers StudyOS at %s', async (Origin) => {
        const preflight = await send('OPTIONS', '/courses/big/outline', {
          Origin,
          'Access-Control-Request-Method': 'PUT',
        });
        expect(preflight.status).toBe(204);

        const res = await send('POST', '/upload', { Origin });
        expect(res.status).toBe(400); // reached the route; there is just no file
        expect(res.headers['access-control-allow-origin']).toBe(Origin);
      });

      it('answers a page it serves itself', async () => {
        const res = await send('POST', '/upload', { Origin: `http://127.0.0.1:${port}` });
        expect(res.status).toBe(400);
      });
    });

    it.each(['localhost', '[::1]'])('answers requests sent to %s', async (name) => {
      const res = await send('GET', '/data', { Host: `${name}:${port}` });
      expect(res.status).toBe(200);
    });
  });
});
