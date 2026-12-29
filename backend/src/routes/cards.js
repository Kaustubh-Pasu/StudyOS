const express = require('express');
const store = require('../db/cards');
const { RATINGS, intervals } = require('../services/recall');
const { resolveToday } = require('../lib/today');
const { RequestError, sendError } = require('../lib/errors');

const router = express.Router();

function requireTopic(conceptId) {
  if (typeof conceptId !== 'string' || !conceptId.trim()) {
    throw new RequestError('Choose a topic for these cards.');
  }
  if (!store.topicExists(conceptId)) throw new RequestError('Topic not found.', 404);
}

function requireCard(id, editing = false) {
  const card = store.getCard(id);
  if (!card) throw new RequestError('Card not found.', 404);
  if (editing && card.kind === 'topic') {
    throw new RequestError('Automatic topic cards cannot be edited or deleted.');
  }
  return card;
}

function cardText(value) {
  const { front, back } = value ?? {};
  for (const side of [front, back]) {
    if (typeof side !== 'string' || !side.trim() || side.length > 2000) {
      throw new RequestError('Give each question and answer between 1 and 2,000 characters.');
    }
  }
  return { front: front.trim(), back: back.trim() };
}

function queueLimit(value = '20') {
  const limit = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : 0;
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new RequestError('Choose a whole number of cards greater than zero.');
  }
  return limit;
}

function queueCard(card, today) {
  const { id, kind, front, back, conceptId, conceptName, courseId, courseName, dueOn } = card;
  return {
    id, kind, front, back, conceptId, conceptName, courseId, courseName, dueOn,
    intervals: intervals(card, today),
  };
}

router.get('/queue', (req, res) => {
  try {
    const today = resolveToday(req.query.today);
    const { due, cards, nextDue } = store.getQueue(today, queueLimit(req.query.limit));
    res.json({ due, cards: cards.map((card) => queueCard(card, today)), nextDue });
  } catch (err) {
    sendError(res, err, 'GET /cards/queue error', 'Could not load recall cards.');
  }
});

router.post('/:id/review', (req, res) => {
  try {
    const { rating, today } = req.body ?? {};
    if (!RATINGS.includes(rating)) throw new RequestError('Choose Again, Hard, Good or Easy.');
    const date = resolveToday(today);
    const card = store.reviewCard(requireCard(req.params.id), rating, date);
    res.json({ ...card, intervals: intervals(card, date) });
  } catch (err) {
    sendError(res, err, 'POST /cards/:id/review error', 'Could not save this rating. Try again.');
  }
});

router.get('/', (req, res) => {
  try {
    requireTopic(req.query.conceptId);
    res.json(store.listCards(req.query.conceptId));
  } catch (err) {
    sendError(res, err, 'GET /cards error', 'Could not load cards for this topic.');
  }
});

router.post('/', (req, res) => {
  try {
    const { conceptId, cards, today } = req.body ?? {};
    requireTopic(conceptId);
    if (!Array.isArray(cards) || cards.length < 1 || cards.length > 50) {
      throw new RequestError('Add between 1 and 50 cards at a time.');
    }
    res.status(201).json(store.createCards(conceptId, cards.map(cardText), resolveToday(today)));
  } catch (err) {
    sendError(res, err, 'POST /cards error', 'Could not add these cards. Try again.');
  }
});

router.patch('/:id', (req, res) => {
  try {
    const card = requireCard(req.params.id, true);
    res.json(store.updateCard(card.id, cardText(req.body)));
  } catch (err) {
    sendError(res, err, 'PATCH /cards/:id error', 'Could not save this card. Try again.');
  }
});

router.delete('/:id', (req, res) => {
  try {
    const card = requireCard(req.params.id, true);
    store.deleteCard(card.id);
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'DELETE /cards/:id error', 'Could not delete this card. Try again.');
  }
});

module.exports = router;
