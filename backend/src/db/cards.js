const crypto = require('crypto');
const { getDb, transaction } = require('./index');
const { addDays, clampDate } = require('../lib/dates');
const { INITIAL_EASE, schedule } = require('../services/recall');

const CARD_FIELDS = `cards.id, cards.concept_id AS conceptId, cards.kind, cards.front, cards.back,
  cards.created_on AS createdOn, cards.due_on AS dueOn, cards.interval_days AS intervalDays,
  cards.ease, cards.reps, cards.lapses`;

function topicExists(conceptId) {
  return Boolean(getDb().prepare('SELECT 1 FROM concepts WHERE id = ?').get(conceptId));
}

function getCard(id) {
  const row = getDb().prepare(
    `SELECT ${CARD_FIELDS}, concepts.name AS conceptName, topic_notes.body AS notes
     FROM cards JOIN concepts ON concepts.id = cards.concept_id
     LEFT JOIN topic_notes ON topic_notes.concept_id = cards.concept_id AND cards.kind = 'topic'
     WHERE cards.id = ?`
  ).get(id);
  return row && withTopicText(row);
}

function listCards(conceptId) {
  return getDb().prepare(
    `SELECT ${CARD_FIELDS} FROM cards WHERE concept_id = ? AND kind = 'card' ORDER BY rowid`
  ).all(conceptId);
}

const INSERT_CARD = `
  INSERT INTO cards (id, concept_id, kind, front, back, created_on, due_on, interval_days, ease, reps, lapses)
  VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 0, 0)`;

function createCards(conceptId, cards, today) {
  return transaction(() => {
    const insert = getDb().prepare(`${INSERT_CARD} RETURNING ${CARD_FIELDS}`);
    return cards.map(({ front, back }) =>
      insert.get(crypto.randomUUID(), conceptId, 'card', front, back, today, today, INITIAL_EASE)
    );
  });
}

function updateCard(id, { front, back }) {
  return getDb().prepare(
    `UPDATE cards SET front = ?, back = ? WHERE id = ? AND kind = 'card' RETURNING ${CARD_FIELDS}`
  ).get(front, back, id);
}

function deleteCard(id) {
  getDb().prepare("DELETE FROM cards WHERE id = ? AND kind = 'card'").run(id);
}

function topicFront(name) {
  return `Explain "${name}" from memory.`;
}

// Renaming a topic or changing notes should never reset its schedule.
function withTopicText({ notes, ...card }) {
  if (card.kind !== 'topic') return card;
  return { ...card, front: topicFront(card.conceptName), back: notes ?? '' };
}

// A student's first visit might be weeks after finishing the topic.
function addMissingTopics() {
  const missing = getDb().prepare(
    `SELECT concepts.id, concepts.name, completions.finished_on AS finishedOn
     FROM completions JOIN concepts ON concepts.id = completions.concept_id
     WHERE NOT EXISTS (SELECT 1 FROM cards WHERE concept_id = concepts.id AND kind = 'topic')`
  ).all();
  if (!missing.length) return;
  const insert = getDb().prepare(INSERT_CARD);
  for (const { id, name, finishedOn } of missing) {
    const createdOn = clampDate(finishedOn);
    insert.run(crypto.randomUUID(), id, 'topic', topicFront(name), '', createdOn, addDays(createdOn, 1), INITIAL_EASE);
  }
}

// Take one from each course in turn within a due date. Limit the selection
// before loading the notes, which can be much longer than the cards.
function dueCards(today, limit) {
  return getDb().prepare(
    `WITH ranked AS (
       SELECT cards.id, cards.due_on, modules.course_id,
              ROW_NUMBER() OVER (
                PARTITION BY cards.due_on, modules.course_id ORDER BY cards.rowid
              ) AS turn
       FROM cards JOIN completions USING (concept_id)
       JOIN concepts ON concepts.id = cards.concept_id
       JOIN modules ON modules.id = concepts.module_id
       WHERE cards.due_on <= ?
     ), batch AS (
       SELECT * FROM ranked ORDER BY due_on, turn, course_id LIMIT ?
     )
     SELECT ${CARD_FIELDS}, concepts.name AS conceptName, courses.id AS courseId,
            courses.name AS courseName, topic_notes.body AS notes
     FROM batch JOIN cards ON cards.id = batch.id
     JOIN concepts ON concepts.id = cards.concept_id
     JOIN courses ON courses.id = batch.course_id
     LEFT JOIN topic_notes ON topic_notes.concept_id = cards.concept_id AND cards.kind = 'topic'
     ORDER BY batch.due_on, batch.turn, batch.course_id`
  ).all(today, limit).map(withTopicText);
}

function getQueue(today, limit) {
  return transaction(() => {
    addMissingTopics();
    const { due, nextDue } = getDb().prepare(
      `SELECT COUNT(*) FILTER (WHERE due_on <= ?) AS due,
              MIN(due_on) FILTER (WHERE due_on > ?) AS nextDue
       FROM cards JOIN completions USING (concept_id)`
    ).get(today, today);
    return { due, cards: due ? dueCards(today, limit) : [], nextDue };
  });
}

function lastRating(cardId) {
  return getDb().prepare(
    'SELECT rating FROM reviews WHERE card_id = ? ORDER BY id DESC LIMIT 1'
  ).get(cardId)?.rating ?? null;
}

function reviewCard(id, rating, today, seen) {
  return transaction(() => {
    const card = getCard(id);
    if (!card) return null;
    // A retry after a lost response must not advance the same schedule twice.
    // The same rating is that retry; a different one is a conflict with what was saved.
    if (seen && (seen.reps !== card.reps || seen.lapses !== card.lapses || seen.dueOn !== card.dueOn)) {
      const committed = lastRating(card.id);
      return { ...card, rating: committed, conflict: committed !== rating };
    }
    const next = schedule(card, rating, today);
    const db = getDb();
    db.prepare(
      'UPDATE cards SET due_on = ?, interval_days = ?, ease = ?, reps = ?, lapses = ? WHERE id = ?'
    ).run(next.dueOn, next.intervalDays, next.ease, next.reps, next.lapses, card.id);
    db.prepare('INSERT INTO reviews (card_id, reviewed_on, rating) VALUES (?, ?, ?)')
      .run(card.id, today, rating);
    return { ...card, ...next, rating };
  });
}

module.exports = { topicExists, getCard, listCards, createCards, updateCard, deleteCard, getQueue, reviewCard };
