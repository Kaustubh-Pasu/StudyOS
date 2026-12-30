const { RequestError } = require('../lib/errors');
const { isValidDate } = require('../lib/dates');

// Turns what the AI found in an added file into suggestions for the course editor.
// A suggestion can add a topic, a module or a date, or give a date a day. Nothing here
// can express a removal or a rename. Pure: no I/O and no clock.
//
// `outline` is the editor's unsaved draft, as parsePreviewOutline returns it:
//   { modules: [{ key, name, concepts: [{ key, name }] }],
//     dates: [{ key, type, date, description, modules: [moduleKey] }] }
//
// The AI sees labels (M1, T1, D1) in place of keys. They count positions in this outline.
// A draft key can look like a label without being the same one: D3 may be labelled D2.

const OTHER_TOPICS = 'Other topics';
// Assessments a course normally has one of, so they match without a description.
const SINGLE_TYPES = ['midterm', 'final'];

// ── checking the draft ───────────────────────────────────────────────────────

function requireThat(condition) {
  if (!condition) throw new RequestError('Could not read this request.');
}

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value) => typeof value === 'string';

// Names can be blank and a date can have no modules: the draft may be half finished.
function parsePreviewOutline(json) {
  let outline = null;
  try {
    outline = JSON.parse(json);
  } catch {}
  requireThat(isObject(outline) && Array.isArray(outline.modules) && Array.isArray(outline.dates));

  const keys = new Set();
  const modules = outline.modules.map((mod) => {
    const item = parseNamed(mod, keys);
    requireThat(Array.isArray(mod.concepts));
    return { ...item, concepts: mod.concepts.map((concept) => parseNamed(concept, keys)) };
  });
  const moduleKeys = new Set(modules.map((mod) => mod.key));
  return { modules, dates: outline.dates.map((date) => parseDate(date, keys, moduleKeys)) };
}

function claimKey(item, keys) {
  requireThat(isObject(item) && isText(item.key) && item.key !== '' && !keys.has(item.key));
  keys.add(item.key);
  return item.key;
}

function parseNamed(item, keys) {
  const key = claimKey(item, keys);
  requireThat(isText(item.name));
  return { key, name: item.name };
}

function parseDate(item, keys, moduleKeys) {
  const key = claimKey(item, keys);
  const { type, date, description, modules } = item;
  requireThat([type, date, description].every((value) => value === null || isText(value)));
  requireThat(Array.isArray(modules) && modules.every((ref) => moduleKeys.has(ref)));
  requireThat(new Set(modules).size === modules.length);
  return { key, type, date, description, modules };
}

// ── describing the draft for the AI ──────────────────────────────────────────

const tidy = (text) => (isText(text) ? text.trim().replace(/\s+/g, ' ') : '');
const normalize = (text) => tidy(text).toLowerCase();

function describeOutline({ modules, dates }) {
  const named = (name) => tidy(name) || '(no name)';
  const moduleLabels = new Map(modules.map((mod, i) => [mod.key, `M${i + 1}`]));
  const lines = [];
  let topicCount = 0;

  modules.forEach((mod, i) => {
    lines.push(`M${i + 1} ${named(mod.name)}${mod.concepts.length === 0 ? ' (no topics yet)' : ''}`);
    for (const concept of mod.concepts) {
      topicCount += 1;
      lines.push(`  T${topicCount} ${named(concept.name)}`);
    }
  });
  dates.forEach(({ type, date, description, modules: covered }, i) => {
    const day = isValidDate(date) ? date : 'no date yet';
    const labels = covered.map((key) => moduleLabels.get(key)).join(' ') || 'no modules';
    lines.push(`D${i + 1} ${tidy(type) || 'assessment'}, ${day}, "${tidy(description)}", covers ${labels}`);
  });
  return lines.join('\n');
}

// ── reading the answer ───────────────────────────────────────────────────────

// The item a label such as "T3" stands for, or undefined for anything else.
function byLabel(items, letter, label) {
  const [, number] = new RegExp(`^${letter}(\\d+)$`, 'i').exec(tidy(label)) ?? [];
  return number === undefined ? undefined : items[Number(number) - 1];
}

function buildSuggestions(outline, answer) {
  const modules = createModules(outline, answer.newModules.filter(isObject));
  const { matched, concepts } = suggestConcepts(outline, answer.topics, modules);

  // A new module is only worth suggesting with topics in it.
  const used = modules.added.filter((mod) => concepts.some((concept) => concept.module === mod));
  const keys = new Map(used.map((mod, i) => [mod, `add-${i + 1}`]));
  const keyOf = (mod) => mod.key ?? keys.get(mod);

  const { dates, matchedDates } = suggestDates(outline.dates, answer.dates.filter(isObject), (labels) =>
    unique(labels.map(modules.find).filter(Boolean).map(keyOf).filter(Boolean))
  );
  return {
    matched,
    modules: used.map((mod) => ({ key: keyOf(mod), name: mod.name })),
    concepts: concepts.map((concept) => ({ ...concept, module: keyOf(concept.module) })),
    dates,
    matchedDates,
  };
}

const unique = (items) => [...new Set(items)];

// Finds the module a label or a name stands for: one of the outline's, or one of
// `added`, which have no key yet.
function createModules({ modules }, newModules) {
  const added = [];
  const labels = new Map();

  const named = (name) =>
    normalize(name) === '' ? undefined : [...modules, ...added].find((m) => normalize(m.name) === normalize(name));

  function findOrAdd(name) {
    const existing = named(name);
    if (existing) return existing;
    const mod = { name: tidy(name), concepts: [] };
    added.push(mod);
    return mod;
  }

  for (const { label, name } of newModules) {
    if (normalize(label) && normalize(name)) labels.set(normalize(label), findOrAdd(name));
  }
  const find = (label) => byLabel(modules, 'M', label) ?? labels.get(normalize(label)) ?? named(label);
  return { added, find, findOrAdd };
}

function suggestConcepts(outline, topics, modules) {
  const existing = outline.modules.flatMap((mod) => mod.concepts);
  const matched = [];
  const concepts = [];

  for (const { match, module: label, name: rawName, difficulty } of topics) {
    const name = tidy(rawName);
    if (!name) continue;
    const isSame = (item) => normalize(item.name) === normalize(name);

    const labelled = byLabel(existing, 'T', match);
    const mod = modules.find(label);
    const known = labelled ?? mod?.concepts.find(isSame);
    if (known) {
      const listed = matched.some((item) => isSame(item) && item.concept === known.key);
      if (!listed) matched.push({ name, concept: known.key });
      continue;
    }

    const target = mod ?? modules.findOrAdd(OTHER_TOPICS);
    if (concepts.some((concept) => concept.module === target && isSame(concept))) continue;
    const other = outline.modules.find((m) => m !== target && m.concepts.some(isSame));
    concepts.push({ module: target, name, difficulty, alsoIn: other?.key ?? null });
  }
  return { matched, concepts };
}

// ── dates ────────────────────────────────────────────────────────────────────

// What the file says about a date must never end in nothing: it becomes a suggestion, or
// it is listed in `matchedDates`, or your date already says the same.
//
// `moduleKeys` turns the AI's module labels into keys.
function suggestDates(existing, found, moduleKeys) {
  const read = found.map(({ match, type, date, description, modules }) => ({
    labelled: byLabel(existing, 'D', match),
    type: tidy(type) || null,
    date: isValidDate(date) ? date : null,
    description: tidy(description),
    modules: moduleKeys(Array.isArray(modules) ? modules : []),
  }));
  // The surest matches come first, so that a wrongly matched quiz can't take the place of
  // the real one, or of the final.
  const paired = read
    .map((date) => ({ date, known: date.labelled ?? sameAssessment(existing, read, date) }))
    .sort((a, b) => matchDoubt(a) - matchDoubt(b));

  const result = { dates: [], matchedDates: [] };
  for (const { date, known } of paired) {
    const handled = known !== undefined && suggestDay(result, known, date);
    if (!handled) suggestNewDate(result, existing, date);
  }
  return result;
}

const isSameKind = (a, b) =>
  normalize(a.type) === normalize(b.type) && normalize(a.description) === normalize(b.description);

const typeDiffers = (a, b) =>
  Boolean(normalize(a.type) && normalize(b.type)) && normalize(a.type) !== normalize(b.type);

// True when the file's date has a type or description that the other one doesn't have.
const isNamedDifferently = (found, other) =>
  ['type', 'description'].some(
    (field) => normalize(found[field]) !== '' && normalize(found[field]) !== normalize(other[field])
  );

// 0: no match, or nothing speaks against it. 1: another name. 2: another type.
function matchDoubt({ date, known }) {
  if (known === undefined || !isNamedDifferently(date, known)) return 0;
  return typeDiffers(date, known) ? 2 : 1;
}

// The existing assessment an unmatched one clearly is. Several with one name, such as
// weekly homework, are different assessments.
function sameAssessment(existing, dates, found) {
  if (!found.description && !SINGLE_TYPES.includes(normalize(found.type))) return undefined;
  const yours = existing.filter((date) => isSameKind(date, found));
  const theirs = dates.filter((date) => !date.labelled && isSameKind(date, found));
  return yours.length === 1 && theirs.length === 1 ? yours[0] : undefined;
}

// Lists a match that changes nothing, so the student can notice a wrong one.
function listMatch({ matchedDates }, known, found) {
  if (!isNamedDifferently(found, known)) return;
  const { type, date, description } = found;
  const listed = matchedDates.some(
    (other) => other.key === known.key && other.date === date && isSameKind(other, found)
  );
  if (!listed) matchedDates.push({ key: known.key, type, date, description });
}

// Suggests a day for an assessment the course already has. Returns false when the day
// must belong to another assessment.
function suggestDay(result, known, found) {
  const { type, date, description, modules } = found;
  if (date === null || date === known.date) {
    listMatch(result, known, found);
    return true;
  }
  const details = { key: known.key, date, type, description, typeDiffers: typeDiffers(found, known) };
  const earlier = result.dates.filter((suggestion) => suggestion.key === known.key);
  const sameDay = earlier.find((suggestion) => suggestion.date === date);
  if (sameDay && isNamedDifferently(found, sameDay)) return false;

  if (isValidDate(known.date)) {
    if (earlier.length === 0) result.dates.push({ kind: 'conflict', ...details });
    return earlier.length === 0 || sameDay !== undefined;
  }

  // Undated: it can stand for several assessments, each covering some of its modules.
  const covered = known.modules.length === 1 ? known.modules : known.modules.filter((key) => modules.includes(key));
  const taken = earlier.flatMap((suggestion) => suggestion.modules);
  const free = covered.filter((key) => !taken.includes(key));
  if (sameDay) {
    sameDay.modules.push(...free);
    return true;
  }
  const unclear = earlier.some((suggestion) => suggestion.modules.length === 0);
  if (earlier.length > 0 && (unclear || free.length === 0)) return false;
  result.dates.push({ kind: 'fill', ...details, modules: free });
  return true;
}

function suggestNewDate(result, existing, found) {
  const { type, date, description, modules } = found;
  if (!type && !date && !description) return;

  const sameDay = existing.filter(
    (other) => date !== null && other.date === date && normalize(other.type) === normalize(type)
  );
  const known =
    sameDay.find((other) => isSameKind(other, found)) ??
    sameDay.find((other) => !description || !tidy(other.description));
  if (known) {
    listMatch(result, known, found);
    return;
  }

  const twin = result.dates.find((s) => s.kind === 'new' && s.date === date && isSameKind(s, found));
  if (twin) {
    twin.modules = unique([...twin.modules, ...modules]);
    return;
  }
  const sameDayAs = sameDay[0]?.key ?? null;
  result.dates.push({ kind: 'new', type, date, description, modules, sameDayAs });
}

module.exports = { parsePreviewOutline, describeOutline, buildSuggestions };
