const express = require('express');
const { readInsights } = require('../db/insights');
const { buildInsights } = require('../services/insights');
const { resolveToday } = require('../lib/today');
const { sendError } = require('../lib/errors');

const router = express.Router();

router.get('/', (req, res) => {
  try {
    const today = resolveToday(req.query.today);
    res.json(buildInsights(readInsights(today), today));
  } catch (err) {
    sendError(res, err, 'GET /insights error', 'Failed to load study progress.');
  }
});

module.exports = router;
