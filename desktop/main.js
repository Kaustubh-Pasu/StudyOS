// StudyOS desktop shell — Electron main process.
//
// Responsibilities:
//   1. Name the app and claim a single-instance lock.
//   2. Pick a free loopback port.
//   3. Fork the existing Express backend as a utility process, pointing its
//      DATA_DIR at Electron's per-user "userData" directory and its
//      FRONTEND_DIST at the bundled (or dev-built) React app so the backend
//      serves everything same-origin (no CORS needed).
//   4. Poll the backend's /health endpoint until it responds, then load the
//      window against it.
//
// Nothing here talks to an AI provider, the filesystem data, or business logic —
// that all lives in the untouched backend/frontend. This file only wires
// process lifecycle.

const { app, BrowserWindow, dialog, utilityProcess } = require('electron');
const path = require('path');
const net = require('net');
const http = require('http');

const HEALTH_TIMEOUT_MS = 20000;
const HEALTH_POLL_INTERVAL_MS = 250;

// Mutable process-wide state. There is only ever one backend + one primary
// window in this app, so plain module-scoped variables are sufficient.
let backendProcess = null;
let backendPort = null;
let mainWindow = null;

app.setName('StudyOS');

// --- Single instance lock -------------------------------------------------
// A second launch attempt should just focus the existing window instead of
// spawning a second backend on a second port.
const gotLock = app.requestSingleInstanceLock();

if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    launch();

    // macOS: clicking the dock icon when no windows are open should bring
    // the app back rather than requiring a full relaunch.
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length > 0) return;

      if (backendProcess && backendPort) {
        // Backend is already up — just reopen a window against it.
        createWindow(backendPort);
      } else {
        // Shouldn't normally happen (the app quits if the initial launch
        // fails), but fall back to a full relaunch just in case.
        launch();
      }
    });
  });

  app.on('window-all-closed', () => {
    // Standard mac lifecycle: keep the app (and its backend) alive in the
    // dock on macOS; quit everywhere else.
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('before-quit', () => {
    if (backendProcess) {
      backendProcess.kill();
      backendProcess = null;
    }
  });
}

// --- Path resolution (dev vs packaged) ------------------------------------

function resolveBackendEntry() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'backend', 'src', 'index.js')
    : path.join(__dirname, '..', 'backend', 'src', 'index.js');
}

function resolveFrontendDist() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'frontend-dist')
    : path.join(__dirname, '..', 'frontend', 'dist');
}

// --- Free port selection ---------------------------------------------------

// Binds to port 0 (OS picks a free ephemeral port), reads it back, then
// closes the probe socket so the backend process can bind it instead.
function getFreePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

// --- Backend process ---------------------------------------------------

function startBackend(port) {
  const backendEntry = resolveBackendEntry();
  const frontendDist = resolveFrontendDist();

  const child = utilityProcess.fork(backendEntry, [], {
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      DATA_DIR: app.getPath('userData'),
      FRONTEND_DIST: frontendDist,
      NODE_ENV: 'production',
    },
    stdio: 'pipe',
  });

  // Pipe the child's output to the main process console so backend logs
  // (including startup errors) are visible wherever Electron's own stdout
  // ends up (terminal in dev, Console.app in a packaged build).
  if (child.stdout) {
    child.stdout.on('data', (chunk) => process.stdout.write(`[backend] ${chunk}`));
  }
  if (child.stderr) {
    child.stderr.on('data', (chunk) => process.stderr.write(`[backend] ${chunk}`));
  }
  child.on('exit', (code) => {
    console.log(`[backend] process exited with code ${code}`);
  });

  return child;
}

// --- Health polling ---------------------------------------------------

// Polls GET /health every HEALTH_POLL_INTERVAL_MS until it returns 200, or
// rejects once HEALTH_TIMEOUT_MS has elapsed.
function waitForHealth(port, timeoutMs = HEALTH_TIMEOUT_MS, intervalMs = HEALTH_POLL_INTERVAL_MS) {
  const deadline = Date.now() + timeoutMs;

  return new Promise((resolve, reject) => {
    function attempt() {
      const req = http.get(
        { host: '127.0.0.1', port, path: '/health', timeout: intervalMs },
        (res) => {
          res.resume(); // drain the response so the socket can close cleanly
          if (res.statusCode === 200) {
            resolve();
          } else {
            scheduleRetry();
          }
        }
      );
      req.on('error', scheduleRetry);
      req.on('timeout', () => {
        req.destroy();
        scheduleRetry();
      });
    }

    function scheduleRetry() {
      if (Date.now() >= deadline) {
        reject(new Error(`Backend did not become healthy within ${timeoutMs}ms`));
        return;
      }
      setTimeout(attempt, intervalMs);
    }

    attempt();
  });
}

// --- Window ---------------------------------------------------

function createWindow(port) {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  mainWindow.loadURL(`http://127.0.0.1:${port}/`);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// --- Orchestration ---------------------------------------------------

async function launch() {
  try {
    const port = await getFreePort();
    backendPort = port;
    backendProcess = startBackend(port);

    await waitForHealth(port);

    createWindow(port);
  } catch (err) {
    console.error('[main] Failed to launch StudyOS backend:', err);
    dialog.showErrorBox(
      'StudyOS failed to start',
      `The background service did not start correctly.\n\n${err.message}`
    );
    app.quit();
  }
}
