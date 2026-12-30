import { isSameName } from './format';

const ZERO_EPSILON = 1e-9;

function round2(value) {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function formatPercent(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const rounded = Math.round(value * 10) / 10;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

// Pure grade standing calculation for one course.
export function standing(items, target = null) {
  let totalWeight = 0;
  let gradedWeight = 0;
  let earned = 0;

  for (const item of items) {
    totalWeight += item.weight;
    if (item.score !== null && item.score !== undefined) {
      gradedWeight += item.weight;
      earned += item.weight * (item.score / item.maxScore);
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

// One plain sentence describing the current standing and what is needed on what's left.
export function describeStanding(metrics, target = null) {
  if (metrics.totalWeight <= ZERO_EPSILON) {
    return 'Add weights to see your standing.';
  }

  const hasRemaining = metrics.totalWeight - metrics.gradedWeight > ZERO_EPSILON;
  const hasTarget = target !== null && target !== undefined && Number.isFinite(target);

  if (metrics.needed !== null && hasTarget) {
    const targetText = formatPercent(target);
    if (metrics.needed <= 0) {
      return `You're already there — even 0% on what's left reaches ${targetText}%.`;
    }
    if (metrics.needed > 100) {
      return `Out of reach for ${targetText}%: the best possible is ${formatPercent(metrics.highest)}%.`;
    }
    return `You need ${formatPercent(metrics.needed)}% on what's left to reach ${targetText}%.`;
  }

  if (!hasRemaining) {
    const currentText = formatPercent(metrics.current);
    if (hasTarget) {
      const targetText = formatPercent(target);
      if (metrics.current >= target) {
        return `Final standing is ${currentText}% — you reached your ${targetText}% target.`;
      }
      return `Final standing is ${currentText}% — ${formatPercent(target - metrics.current)}% below your ${targetText}% target.`;
    }
    return `All weighted work is graded: ${currentText}%.`;
  }

  if (metrics.current !== null) {
    return `Current standing is ${formatPercent(metrics.current)}% (${formatPercent(metrics.lowest)}%–${formatPercent(metrics.highest)}% possible). Set a target to see what you need.`;
  }
  return "Set a target to see what you need on what's left.";
}

export function weightNotice(totalWeight, itemCount) {
  if (itemCount === 0 || Math.abs(totalWeight - 100) <= 0.01) return null;
  if (totalWeight < 100) {
    return `Weights add up to ${formatPercent(totalWeight)}%, not 100% (${formatPercent(100 - totalWeight)}% unallocated).`;
  }
  return `Weights add up to ${formatPercent(totalWeight)}%, over 100%.`;
}

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// Unique assessment names from GET /courses/:id, keeping the first of each name.
export function assessmentSuggestions(course) {
  const raw = course?.dates ?? course?.modules?.flatMap((m) => m.assessmentDates ?? []) ?? [];
  const names = [];
  for (const entry of raw) {
    const description = entry.description?.trim();
    const type = entry.type?.trim();
    const label = description || (type ? capitalize(type) : '');
    if (!label) continue;
    if (!names.some((existing) => isSameName(existing, label))) {
      names.push(label);
    }
  }
  return names;
}

export function toDraft(courseGrades) {
  return {
    target:
      courseGrades.target === null || courseGrades.target === undefined
        ? ''
        : String(courseGrades.target),
    items: (courseGrades.items ?? []).map((item, index) => ({
      key: item.id || `saved-${index}`,
      id: item.id ?? null,
      name: item.name ?? '',
      weight: String(item.weight ?? ''),
      score: item.score === null || item.score === undefined ? '' : String(item.score),
      maxScore: String(item.maxScore ?? 100),
    })),
  };
}

function parseFinite(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const trimmed = String(raw ?? '').trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : NaN;
}

export function itemPercent(row) {
  const score = parseFinite(row.score);
  const maxScore = parseFinite(row.maxScore);
  if (score === null || Number.isNaN(score) || score < 0) return null;
  if (maxScore === null || Number.isNaN(maxScore) || maxScore <= 0) return null;
  return formatPercent((score / maxScore) * 100);
}

// Computes standing for an editable draft, tolerating half-typed rows.
export function liveStanding(draft) {
  const rawTarget = parseFinite(draft.target);
  const target =
    rawTarget !== null && !Number.isNaN(rawTarget) && rawTarget >= 0 && rawTarget <= 100
      ? rawTarget
      : null;

  const items = [];
  for (const row of draft.items) {
    const weight = parseFinite(row.weight);
    const maxScore = parseFinite(row.maxScore);
    if (weight === null || Number.isNaN(weight) || weight < 0 || weight > 100) continue;
    if (maxScore === null || Number.isNaN(maxScore) || maxScore <= 0) continue;
    const rawScore = parseFinite(row.score);
    const score = rawScore !== null && !Number.isNaN(rawScore) && rawScore >= 0 ? rawScore : null;
    items.push({ weight, score, maxScore });
  }

  return { target, standing: standing(items, target) };
}

export function validateDraft(draft) {
  const target = parseFinite(draft.target);
  if (Number.isNaN(target) || (target !== null && (target < 0 || target > 100))) {
    return { error: 'Target grade must be a number from 0 to 100.' };
  }

  const items = [];
  for (const row of draft.items) {
    const name = row.name.trim();
    if (!name) return { error: 'Every grade item needs a name.' };
    if (name.length > 200) return { error: 'Grade item names can be at most 200 characters.' };

    const weight = parseFinite(row.weight);
    if (weight === null || Number.isNaN(weight) || weight < 0 || weight > 100) {
      return { error: `Weight for "${name}" must be from 0 to 100.` };
    }

    const maxScore = parseFinite(row.maxScore);
    if (maxScore === null || Number.isNaN(maxScore) || maxScore <= 0) {
      return { error: `Max score for "${name}" must be greater than 0.` };
    }

    const score = parseFinite(row.score);
    if (Number.isNaN(score) || (score !== null && score < 0)) {
      return { error: `Score for "${name}" must be 0 or higher.` };
    }

    items.push({
      ...(row.id ? { id: row.id } : {}),
      name,
      weight,
      score,
      maxScore,
    });
  }

  return { value: { target, items } };
}

export function isDraftDirty(draft, saved) {
  const baseline = toDraft(saved);
  if (draft.target.trim() !== baseline.target.trim()) return true;
  if (draft.items.length !== baseline.items.length) return true;
  return draft.items.some((item, index) => {
    const base = baseline.items[index];
    return (
      item.id !== base.id ||
      item.name !== base.name ||
      item.weight !== base.weight ||
      item.score !== base.score ||
      item.maxScore !== base.maxScore
    );
  });
}
