const { RequestError } = require('../lib/errors');

const ZERO_EPSILON = 1e-9;

function round2(value) {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

// Pure grade standing calculation for one course.
// `items` are { weight, score, maxScore }; `target` is a number or null.
function standing(items, target = null) {
  let totalWeight = 0;
  let gradedWeight = 0;
  let earned = 0;

  for (const item of items) {
    const weight = item.weight;
    totalWeight += weight;
    if (item.score !== null && item.score !== undefined) {
      gradedWeight += weight;
      earned += weight * (item.score / item.maxScore);
    }
  }

  if (totalWeight <= ZERO_EPSILON) {
    return {
      current: null,
      gradedWeight: 0,
      totalWeight: 0,
      lowest: null,
      highest: null,
      needed: null,
    };
  }

  const remainingWeight = totalWeight - gradedWeight;
  const current = gradedWeight > ZERO_EPSILON ? round2((earned / gradedWeight) * 100) : null;
  const lowest = round2((earned / totalWeight) * 100);
  const highest = round2(((earned + remainingWeight) / totalWeight) * 100);

  let needed = null;
  if (target !== null && target !== undefined && remainingWeight > ZERO_EPSILON) {
    const requiredTotal = (target / 100) * totalWeight;
    const rawNeeded = ((requiredTotal - earned) / remainingWeight) * 100;
    needed = rawNeeded <= 0 ? 0 : round2(rawNeeded);
  }

  return {
    current,
    gradedWeight: round2(gradedWeight),
    totalWeight: round2(totalWeight),
    lowest,
    highest,
    needed,
  };
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

// Validates and normalizes the body of PUT /grades/:courseId.
function checkGradesInput(body) {
  if (!isPlainObject(body)) {
    throw new RequestError('Could not read this request.');
  }

  let target = null;
  if (body.target !== null && body.target !== undefined) {
    if (!isFiniteNumber(body.target) || body.target < 0 || body.target > 100) {
      throw new RequestError('Target grade must be a number from 0 to 100.');
    }
    target = body.target;
  }

  if (!Array.isArray(body.items)) {
    throw new RequestError('Items must be a list.');
  }

  const items = body.items.map((item) => {
    if (!isPlainObject(item)) {
      throw new RequestError('Each grade item must be an object.');
    }
    if (typeof item.name !== 'string' || item.name.trim() === '') {
      throw new RequestError('Every grade item needs a name.');
    }
    const name = item.name.trim();
    if (name.length > 200) {
      throw new RequestError('Grade item names can be at most 200 characters.');
    }
    if (!isFiniteNumber(item.weight) || item.weight < 0 || item.weight > 100) {
      throw new RequestError(`Weight for "${name}" must be from 0 to 100.`);
    }
    if (!isFiniteNumber(item.maxScore) || item.maxScore <= 0) {
      throw new RequestError(`Max score for "${name}" must be greater than 0.`);
    }
    let score = null;
    if (item.score !== null && item.score !== undefined) {
      if (!isFiniteNumber(item.score) || item.score < 0) {
        throw new RequestError(`Score for "${name}" must be 0 or higher.`);
      }
      score = item.score;
    }

    return {
      id: typeof item.id === 'string' ? item.id : null,
      name,
      weight: item.weight,
      score,
      maxScore: item.maxScore,
    };
  });

  return { target, items };
}

module.exports = { standing, checkGradesInput };
