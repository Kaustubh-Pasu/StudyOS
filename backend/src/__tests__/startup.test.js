const fs = require('fs');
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
function startServer(port, done) {
  return new Promise((resolve) => {
    const output = { stdout: '', stderr: '', code: null };
    child = spawn(process.execPath, ['src/index.js'], {
      cwd: BACKEND_ROOT,
      env: { ...process.env, DATA_DIR: dataDir(), PORT: String(port), HOST: '127.0.0.1' },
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
});
