const express = require('express');
const { listTopics, getTopic, hasTopic, getNotes, listCardFronts, saveNotes, saveGuide } = require('../db/topics');
const { writeGuide, suggestCards, checkAnswer } = require('../services/ai');
const { conceptMinutes } = require('../services/scheduler');
const { RequestError, sendError } = require('../lib/errors');

const router = express.Router();

const MAX_NOTES = 50_000;
const MAX_ANSWER = 10_000;

function notFound() {
  return new RequestError('Topic not found.', 404);
}

function requireTopic(id) {
  const topic = getTopic(id);
  if (!topic) throw notFound();
  return topic;
}

function readNotes(body) {
  const notes = body?.notes;
  if (typeof notes !== 'string') throw new RequestError('notes must be text.');
  if (notes.length > MAX_NOTES) {
    throw new RequestError('These notes are too long. The limit is 50,000 characters.');
  }
  return notes;
}

function readAnswer(body) {
  const answer = body?.answer;
  if (typeof answer !== 'string' || !answer.trim()) {
    throw new RequestError('Write an answer first, so there is something to check.');
  }
  if (answer.length > MAX_ANSWER) {
    throw new RequestError('This answer is too long to check. The limit is 10,000 characters.');
  }
  return answer;
}

// GET /topics — every topic, for search
router.get('/', (_req, res) => {
  try {
    res.json(listTopics());
  } catch (err) {
    sendError(res, err, 'GET /topics error', 'Failed to read topics.');
  }
});

// GET /topics/:id — one topic with its notes, guide and study time
router.get('/:id', (req, res) => {
  try {
    const topic = requireTopic(req.params.id);
    res.json({ ...topic, minutes: conceptMinutes(topic.difficulty) });
  } catch (err) {
    sendError(res, err, 'GET /topics/:id error', 'Failed to read this topic.');
  }
});

// PUT /topics/:id/notes — replace the notes; empty ones are removed. With the `revision` the
// caller last saw, notes that changed since are answered instead of being replaced.
router.put('/:id/notes', (req, res) => {
  try {
    if (!hasTopic(req.params.id)) throw notFound();
    const notes = readNotes(req.body);
    const stored = getNotes(req.params.id);
    if (req.body.revision !== undefined && req.body.revision !== stored.revision) {
      return res.status(409).json({ error: 'These notes were changed somewhere else.', ...stored });
    }
    res.json({ ok: true, revision: saveNotes(req.params.id, notes) });
  } catch (err) {
    sendError(res, err, 'PUT /topics/:id/notes error', 'Failed to save your notes.');
  }
});

// The request that was last asked to write each topic's guide.
const writing = new Map();

// POST /topics/:id/guide — write a study guide, replacing the one there is
router.post('/:id/guide', async (req, res) => {
  const { id } = req.params;
  try {
    const topic = requireTopic(id);
    writing.set(id, req);
    const guide = await writeGuide(topic);
    if (writing.get(id) !== req) throw new RequestError('A newer guide for this topic was asked for.', 409);
    if (!saveGuide(id, guide)) throw notFound();
    res.json(guide);
  } catch (err) {
    sendError(res, err, 'POST /topics/:id/guide error', 'Failed to write a guide.');
  } finally {
    if (writing.get(id) === req) writing.delete(id);
  }
});

// POST /topics/:id/cards/suggest — cards to choose from. Stores nothing.
router.post('/:id/cards/suggest', async (req, res) => {
  try {
    const topic = requireTopic(req.params.id);
    res.json(await suggestCards(topic, listCardFronts(topic.id)));
  } catch (err) {
    sendError(res, err, 'POST /topics/:id/cards/suggest error', 'Failed to suggest cards.');
  }
});

// POST /topics/:id/check — feedback on an explanation from memory. Stores nothing.
router.post('/:id/check', async (req, res) => {
  try {
    const topic = requireTopic(req.params.id);
    res.json(await checkAnswer(topic, readAnswer(req.body)));
  } catch (err) {
    sendError(res, err, 'POST /topics/:id/check error', 'Failed to check your answer.');
  }
});

module.exports = router;
