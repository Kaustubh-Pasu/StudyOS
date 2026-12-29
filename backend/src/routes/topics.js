const express = require('express');
const { listTopics, getTopic, hasTopic, listCardFronts, saveNotes, saveGuide } = require('../db/topics');
const { writeGuide, suggestCards, checkAnswer } = require('../services/ai');
const { conceptMinutes } = require('../services/scheduler');
const { RequestError, sendError } = require('../lib/errors');

const router = express.Router();

const MAX_NOTES = 50_000;
const MAX_ANSWER = 10_000;

// Notes in some languages take more bytes than the app-wide JSON limit allows. A body that
// was read before it got here is left alone.
router.use(express.json({ limit: '1mb' }));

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

// PUT /topics/:id/notes — replace the notes; empty ones are removed
router.put('/:id/notes', (req, res) => {
  try {
    if (!hasTopic(req.params.id)) throw notFound();
    saveNotes(req.params.id, readNotes(req.body));
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'PUT /topics/:id/notes error', 'Failed to save your notes.');
  }
});

// POST /topics/:id/guide — write a study guide, replacing the one there is
router.post('/:id/guide', async (req, res) => {
  try {
    const guide = await writeGuide(requireTopic(req.params.id));
    if (!saveGuide(req.params.id, guide)) throw notFound();
    res.json(guide);
  } catch (err) {
    sendError(res, err, 'POST /topics/:id/guide error', 'Failed to write a guide.');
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
