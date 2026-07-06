require('dotenv').config();
const express = require('express');
const path = require('path');
const cors = require('cors');
const uploadRouter = require('./routes/upload');
const chatRouter = require('./routes/chat');
const preferencesRouter = require('./routes/preferences');
const scheduleRouter = require('./routes/schedule');
const coursesRouter = require('./routes/courses');
const settingsRouter = require('./routes/settings');

const app = express();
const PORT = process.env.PORT || 3001;

const ALLOWED_ORIGINS = process.env.FRONTEND_URL
  ? [process.env.FRONTEND_URL]
  : ['http://localhost:5173', 'http://localhost:3000'];
app.use(cors({ origin: ALLOWED_ORIGINS }));
app.use(express.json());
app.use((req, _res, next) => { console.log(`${req.method} ${req.path}`); next(); });
app.get('/health', (_req, res) => res.json({ ok: true }));
app.use('/upload', uploadRouter);
app.use('/chat', chatRouter);
app.use('/preferences', preferencesRouter);
app.use('/schedule', scheduleRouter);
app.use('/courses', coursesRouter);
app.use('/settings', settingsRouter);

// Packaged (desktop) mode: FRONTEND_DIST points at the built React app.
// Serve it statically with an SPA fallback. Placed after all API routers so
// this never shadows an API route. In dev, FRONTEND_DIST is unset and this
// block is skipped entirely — current dev behavior is unchanged.
if (process.env.FRONTEND_DIST) {
  const dist = process.env.FRONTEND_DIST;
  app.use(express.static(dist));
  app.get('*', (req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
    res.sendFile(path.join(dist, 'index.html'));
  });
}

// HOST is unset in dev and Docker, so the server binds all interfaces — the
// nginx frontend container must be able to reach the backend container. The
// desktop shell sets HOST=127.0.0.1 to keep the bundled backend on loopback
// only, never exposed to the local network.
const HOST = process.env.HOST;
const onReady = () =>
  console.log(`StudyOS backend running on http://${HOST || 'localhost'}:${PORT}`);
if (HOST) {
  app.listen(PORT, HOST, onReady);
} else {
  app.listen(PORT, onReady);
}
