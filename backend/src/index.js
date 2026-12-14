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
const dataRouter = require('./routes/data');
const { localOnly } = require('./lib/localOnly');
const { getDb } = require('./db');

const app = express();
const PORT = process.env.PORT || 3001;

const ALLOWED_ORIGINS = process.env.FRONTEND_URL
  ? [process.env.FRONTEND_URL]
  : ['http://localhost:5173', 'http://localhost:3000'];
app.use(localOnly);
app.use(cors({ origin: ALLOWED_ORIGINS }));
app.use((req, _res, next) => { console.log(`${req.method} ${req.path}`); next(); });
// Before express.json(): these accept larger bodies.
app.use('/data', dataRouter);
app.use('/courses', coursesRouter);
app.use(express.json());
app.get('/health', (_req, res) => res.json({ ok: true }));
app.use('/upload', uploadRouter);
app.use('/chat', chatRouter);
app.use('/preferences', preferencesRouter);
app.use('/schedule', scheduleRouter);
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

// There is no login, so only this computer can connect by default. The Docker
// image sets HOST=0.0.0.0 because the port has to be reachable from outside the
// container; docker-compose.yml then publishes it to this computer only.
const HOST = process.env.HOST || '127.0.0.1';

// Open the database before listening, so a problem with it (a damaged old data
// file, a database from a newer version) stops the server with a clear message
// instead of failing on the first request.
try {
  getDb();
} catch (err) {
  console.error(`StudyOS cannot start: ${err.message}`);
  process.exit(1);
}

app.listen(PORT, HOST, () => console.log(`StudyOS backend running on http://${HOST}:${PORT}`));
