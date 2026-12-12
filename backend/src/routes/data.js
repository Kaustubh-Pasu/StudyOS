const express = require('express');
const {
  exportData,
  previewImport,
  importData,
  deleteEverything,
  describeStorage,
} = require('../services/ownData');
const { resolveToday } = require('../lib/today');
const { RequestError, sendError } = require('../lib/errors');

const router = express.Router();

// Exports are larger than the app-wide JSON limit, so this router has its own
// parser and is mounted before the app-wide one. It only reads
// application/json, which a browser won't send from another site without asking.
router.use(express.json({ limit: '10mb' }));

// Without this the browser could keep a copy of an export after a delete.
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

// GET /data — what is stored and where
router.get('/', (_req, res) => {
  try {
    res.json(describeStorage());
  } catch (err) {
    sendError(res, err, 'GET /data error', 'Failed to check your data.');
  }
});

// GET /data/export — everything except the AI settings
router.get('/export', (_req, res) => {
  try {
    res.json(exportData(new Date()));
  } catch (err) {
    sendError(res, err, 'GET /data/export error', 'Failed to export your data.');
  }
});

// POST /data/import/preview — check and describe a file without saving it
router.post('/import/preview', (req, res) => {
  try {
    res.json(previewImport(req.body.file));
  } catch (err) {
    sendError(res, err, 'POST /data/import/preview error', 'Failed to read this file.');
  }
});

// POST /data/import — add courses from a file, or replace everything with it
router.post('/import', (req, res) => {
  try {
    const { mode, file, courseIds, includeFinished } = req.body;
    const today = resolveToday(req.body.today);
    res.json(importData({ mode, file, courseIds, includeFinished, today }));
  } catch (err) {
    sendError(res, err, 'POST /data/import error', 'Failed to import this file. Nothing was changed.');
  }
});

// DELETE /data — delete everything StudyOS has stored
router.delete('/', (_req, res) => {
  try {
    deleteEverything();
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'DELETE /data error', 'Failed to delete everything. Try again.');
  }
});

// A body the parser could not read.
router.use((err, _req, res, _next) => {
  const problem =
    err.type === 'entity.too.large'
      ? new RequestError('This file is too big. The limit is 10 MB.', 413)
      : new RequestError("This isn't a StudyOS export.");
  sendError(res, problem);
});

module.exports = router;
