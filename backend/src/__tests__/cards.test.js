const express = require('express');
const request = require('supertest');
const cardsRouter = require('../routes/cards');
const { createCourse, updateModules } = require('../db/courses');
const { addProgress, reopenConcept, completeConcept } = require('../db/plan');
const { getCard } = require('../db/cards');
const { readEverything, replaceEverything } = require('../db/backup');
const { exportData, importData } = require('../services/ownData');
const { useTempData } = require('./helpers/tempData');

useTempData();
const app = express();
app.use(express.json());
app.use('/cards', cardsRouter);

const TODAY = '2026-12-31';
const TOMORROW = '2027-01-01';
const QUESTION = { front: 'What ends a recursive call?', back: 'A base case.' };

function topic(courseId = 'cs', finishedOn = TODAY) {
  const course = createCourse({
    id: courseId, name: courseId.toUpperCase(),
    modules: [{ name: 'Functions', concepts: [{ name: 'Recursion' }] }],
  });
  const { id } = course.modules[0].concepts[0];
  if (finishedOn) addProgress(id, { finished: { plannedOn: TODAY, finishedOn, position: 0 } });
  return id;
}

function queue(today = TODAY, limit) {
  return request(app).get('/cards/queue').query({ today, limit });
}

function add(conceptId, cards = [QUESTION], today = TODAY) {
  return request(app).post('/cards').send({ conceptId, cards, today });
}

function review(id, rating, today = TODAY, seen) {
  return request(app).post(`/cards/${id}/review`).send({ rating, today, seen });
}

describe('Recall queue', () => {
  it('distinguishes no finished work from nothing due and makes just one card per finished topic', async () => {
    expect((await queue()).body).toEqual({ due: 0, cards: [], nextDue: null });
    const conceptId = topic();
    expect((await queue()).body).toEqual({ due: 0, cards: [], nextDue: TOMORROW });
    const { body } = await queue(TOMORROW);
    expect(body).toEqual({
      due: 1, nextDue: null,
      cards: [{
        id: expect.any(String), kind: 'topic', front: 'Explain "Recursion" from memory.', back: '',
        conceptId, conceptName: 'Recursion', courseId: 'cs', courseName: 'CS', dueOn: TOMORROW, reps: 0, lapses: 0,
        intervals: { again: '1 day', hard: '1 day', good: '1 day', easy: '3 days' },
      }],
    });
    expect((await queue(TOMORROW)).body).toEqual(body);
    expect((await request(app).get('/cards').query({ conceptId })).body).toEqual([]);
  });

  it('uses the last real day of the month before scheduling a legacy completion', async () => {
    topic('cs', '2026-02-30');
    const [card] = (await queue('2026-03-01')).body.cards;
    expect(getCard(card.id)).toMatchObject({ createdOn: '2026-02-28', dueOn: '2026-03-01' });
  });

  it('exports old card and review dates as real dates that can be imported', async () => {
    const { body: [card] } = await add(topic());
    await review(card.id, 'good');
    const data = readEverything();
    const [old] = data.courses[0].modules[0].concepts[0].cards;
    old.createdOn = '2026-02-30';
    old.dueOn = '2026-04-31';
    old.reviews[0].reviewedOn = '2026-02-29';
    replaceEverything(data);

    const file = exportData(new Date());
    expect(file.courses[0].modules[0].concepts[0].cards[0]).toMatchObject({
      createdOn: '2026-02-28', dueOn: '2026-04-30', reviews: [{ reviewedOn: '2026-02-28' }],
    });
    expect(importData({ mode: 'replace', file })).toMatchObject({ courseCount: 1 });
  });

  it('orders overdue days first, alternates courses on a tie and counts beyond the limit', async () => {
    const first = topic('a', '2026-12-28');
    const second = topic('b');
    await add(first, Array(20).fill(QUESTION)).expect(201);
    await add(second);
    const { body } = await queue(TODAY, 4);
    expect(body).toMatchObject({ due: 22, nextDue: TOMORROW });
    expect(body.cards.map((card) => card.courseId)).toEqual(['a', 'a', 'b', 'a']);
    expect(body.cards[0].dueOn).toBe('2026-12-29');
    expect((await queue()).body.cards).toHaveLength(20);
  });

  it('hides both kinds and future dates while reopened, keeping past ratings and using the new name', async () => {
    const conceptId = topic('cs', '2026-12-30');
    await add(conceptId);
    const topicCard = (await queue()).body.cards.find((card) => card.kind === 'topic');
    await review(topicCard.id, 'easy').expect(200);
    reopenConcept(conceptId);
    expect((await queue()).body).toEqual({ due: 0, cards: [], nextDue: null });
    updateModules('cs', [{ name: 'Calls', concepts: [{ id: conceptId, name: 'The stack' }] }]);
    completeConcept(conceptId, TODAY);
    expect((await queue()).body).toMatchObject({ due: 1, nextDue: '2027-01-03' });
    expect((await queue('2027-01-03')).body.cards[1]).toMatchObject({
      id: topicCard.id, front: 'Explain "The stack" from memory.', dueOn: '2027-01-03',
    });
  });

  it('allows another rating in the same session and saves the previewed interval', async () => {
    const { body: [card] } = await add(topic());
    const missed = await review(card.id, 'again');
    expect(missed.body).toMatchObject({ lapses: 1, reps: 0, dueOn: TOMORROW, intervals: { easy: '3 days' } });
    await review(card.id, 'good');
    const next = await review(card.id, 'good', TOMORROW);
    expect(next.body).toMatchObject({ dueOn: '2027-01-04', intervalDays: 3, reps: 2, lapses: 1 });
    expect((await queue('2027-01-04')).body.cards[1].intervals).toEqual(next.body.intervals);
  });

  it('returns the saved rating on retry but counts a fresh repeat even with the same due date', async () => {
    await add(topic());
    const [{ id, reps, lapses, dueOn }] = (await queue()).body.cards;
    const seen = { reps, lapses, dueOn };
    const first = await review(id, 'again', TODAY, seen).expect(200);
    expect((await review(id, 'again', TODAY, seen)).body).toEqual(first.body);

    const repeat = { reps: 0, lapses: 1, dueOn: TOMORROW };
    const second = await review(id, 'again', TODAY, repeat).expect(200);
    expect(second.body).toMatchObject({ reps: 0, lapses: 2, dueOn: TOMORROW });
    expect((await review(id, 'again', TODAY, repeat)).body).toEqual(second.body);

    const latest = { ...repeat, lapses: 2 };
    const good = await review(id, 'good', TODAY, latest).expect(200);
    expect(good.body).toMatchObject({ reps: 1, lapses: 2, dueOn: TOMORROW });
    expect((await review(id, 'good', TODAY, latest)).body).toEqual(good.body);
    const wrongDate = { ...latest, reps: 1, dueOn: TODAY };
    expect((await review(id, 'good', TODAY, wrongDate)).body).toEqual(good.body);
    const [stored] = readEverything().courses[0].modules[0].concepts[0].cards;
    expect(stored.reviews.map((item) => item.rating)).toEqual(['again', 'again', 'good']);
  });

  it('returns the committed rating on a same retry and conflicts when the rating differs', async () => {
    await add(topic());
    const [{ id, reps, lapses, dueOn }] = (await queue()).body.cards;
    const seen = { reps, lapses, dueOn };
    const easy = await review(id, 'easy', TODAY, seen).expect(200);
    expect(easy.body.rating).toBe('easy');

    const retry = await review(id, 'easy', TODAY, seen).expect(200);
    expect(retry.body).toEqual(easy.body);

    const conflict = await review(id, 'again', TODAY, seen).expect(409);
    expect(conflict.body).toMatchObject({ rating: 'easy', reps: easy.body.reps, dueOn: easy.body.dueOn });
    const [stored] = readEverything().courses[0].modules[0].concepts[0].cards;
    expect(stored.reviews.map((item) => item.rating)).toEqual(['easy']);
    expect(stored).toMatchObject({ reps: easy.body.reps, dueOn: easy.body.dueOn, intervalDays: easy.body.intervalDays });
  });

  it('rejects unknown ratings, invalid dates and invalid limits without moving the card', async () => {
    const { body: [card] } = await add(topic());
    await review(card.id, 'great').expect(400);
    await review(card.id, 'good', '2026-02-29').expect(400);
    await review(card.id, 'good', TODAY, { dueOn: TODAY }).expect(400);
    await queue('yesterday').expect(400);
    for (const limit of ['0', '-1', '2.5', '1x', '']) await queue(TODAY, limit).expect(400);
    expect((await queue()).body.due).toBe(1);
  });
});

describe('Cards on a topic', () => {
  it('edits questions without resetting progress, and deletes only the chosen card', async () => {
    const conceptId = topic();
    const { body: [first, second] } = await add(conceptId, [QUESTION, { front: ' Q ', back: ' A ' }]);
    expect(second).toMatchObject({ front: 'Q', back: 'A', kind: 'card', conceptId });
    await review(first.id, 'hard');
    await request(app).patch(`/cards/${first.id}`).send({ ...QUESTION, back: '' }).expect(400);
    const edited = await request(app).patch(`/cards/${first.id}`).send({ ...QUESTION, back: 'Base case' });
    expect(edited.body).toMatchObject({ back: 'Base case', dueOn: TOMORROW, reps: 1 });
    await request(app).delete(`/cards/${second.id}`).expect(200);
    expect((await request(app).get('/cards').query({ conceptId })).body).toEqual([edited.body]);
  });

  it('accepts cards before finishing, but keeps them out of recall', async () => {
    const conceptId = topic('cs', null);
    await add(conceptId, Array(50).fill(QUESTION)).expect(201);
    await add(conceptId, [{ ...QUESTION, back: 'a'.repeat(2000) }]).expect(201);
    expect((await queue()).body).toEqual({ due: 0, cards: [], nextDue: null });
  });

  it('validates the entire batch before saving anything', async () => {
    const conceptId = topic();
    for (const cards of [null, [], Array(51).fill(QUESTION), [null], [QUESTION, { front: ' ', back: 'A' }],
      [{ ...QUESTION, back: 42 }], [{ ...QUESTION, front: 'x'.repeat(2001) }]]) {
      await add(conceptId, cards).expect(400);
    }
    await add(conceptId, [QUESTION], '2026-02-30').expect(400);
    expect((await request(app).get('/cards').query({ conceptId })).body).toEqual([]);
  });

  it('protects automatic cards and distinguishes missing resources from bad input', async () => {
    topic();
    const [card] = (await queue(TOMORROW)).body.cards;
    await request(app).patch(`/cards/${card.id}`).send(QUESTION).expect(400);
    await request(app).delete(`/cards/${card.id}`).expect(400);
    await request(app).get('/cards').expect(400);
    await request(app).get('/cards?conceptId=gone').expect(404);
    await add('gone').expect(404);
    await review('gone', 'easy').expect(404);
    await request(app).patch('/cards/gone').send(QUESTION).expect(404);
    await request(app).delete('/cards/gone').expect(404);
  });
});
