require('dotenv').config();
const express = require('express');
const cors = require('cors');
const uploadRouter = require('./routes/upload');
const chatRouter = require('./routes/chat');
const preferencesRouter = require('./routes/preferences');
const scheduleRouter = require('./routes/schedule');
const coursesRouter = require('./routes/courses');
const settingsRouter = require('./routes/settings');
const dataRouter = require('./routes/data');
const topicsRouter = require('./routes/topics');
const cardsRouter = require('./routes/cards');
const sessionsRouter = require('./routes/sessions');
const todosRouter = require('./routes/todos');
const gradesRouter = require('./routes/grades');
const insightsRouter = require('./routes/insights');
const calendarRouter = require('./routes/calendar');
const { localOnly } = require('./lib/localOnly');
const { allowedOrigins, ownPagesOnly } = require('./lib/ownPagesOnly');
const { getDb } = require('./db');

const app = express();
const PORT = process.env.PORT || 3001;

app.use(localOnly);
app.use(ownPagesOnly);
app.use(cors({ origin: allowedOrigins() }));
app.use((req, _res, next) => { console.log(`${req.method} ${req.path}`); next(); });
// Before express.json(): these accept larger bodies.
app.use('/data', dataRouter);
app.use('/courses', coursesRouter);
app.use(express.json({ limit: '1mb' })); // room for a topic's longest notes, or 50 long cards
app.get('/health', (_req, res) => res.json({ ok: true }));
app.use('/upload', uploadRouter);
app.use('/chat', chatRouter);
app.use('/preferences', preferencesRouter);
app.use('/schedule', scheduleRouter);
app.use('/settings', settingsRouter);
app.use('/topics', topicsRouter);
app.use('/cards', cardsRouter);
app.use('/sessions', sessionsRouter);
app.use('/todos', todosRouter);
app.use('/grades', gradesRouter);
app.use('/insights', insightsRouter);
app.use('/calendar', calendarRouter);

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
