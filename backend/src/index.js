require('dotenv').config();
const express = require('express');
const cors = require('cors');
const uploadRouter = require('./routes/upload');
const chatRouter = require('./routes/chat');
const preferencesRouter = require('./routes/preferences');
const scheduleRouter = require('./routes/schedule');
const coursesRouter = require('./routes/courses');

const app = express();
const PORT = process.env.PORT || 3001;

const ALLOWED_ORIGINS = process.env.FRONTEND_URL
  ? [process.env.FRONTEND_URL]
  : ['http://localhost:5173', 'http://localhost:3000'];
app.use(cors({ origin: ALLOWED_ORIGINS }));
app.use(express.json());
app.use((req, _res, next) => { console.log(`${req.method} ${req.path}`); next(); });
app.use('/upload', uploadRouter);
app.use('/chat', chatRouter);
app.use('/preferences', preferencesRouter);
app.use('/schedule', scheduleRouter);
app.use('/courses', coursesRouter);

app.listen(PORT, () => {
  console.log(`StudyOS backend running on http://localhost:${PORT}`);
});
