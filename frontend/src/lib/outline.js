// The course editor's draft: a copy of the course that changes in the browser until
// the student saves it. Pure — no React, no I/O. Every function returns a new draft.
// Unit-tested in outline.test.js.
//
// draft   = { name, modules, dates, newFiles: [name], nextKey }
// module  = { key, id?, name, removed, concepts: [{ key, id?, name, difficulty, finished, removed, source? }] }
// date    = { key, id?, type, date, description, modules: [moduleKey], removed, fromStored }
//
// `fromStored` is true for a stored date and for one split off from it. `source` is the name of the
// file an added topic came from.
//
// `key` is the stored id, or new-1, new-2… for something added here. Removed items
// stay in the draft so they can be shown crossed out and brought back.

import { isRealDate, shortDate } from './dashboard';

const DEFAULT_DIFFICULTY = 3;
const NAME_PROBLEM = 'Every course, module and topic needs a name.';

const isKept = (item) => !item.removed;
const isBlank = (text) => !text?.trim();

export function toDraft(course) {
  const finished = new Set(course.finishedIds);
  const modules = course.modules.map(({ id, name, concepts }) => ({
    key: id,
    id,
    name,
    removed: false,
    concepts: concepts.map((c) => ({
      key: c.id,
      id: c.id,
      name: c.name,
      difficulty: c.difficulty,
      finished: finished.has(c.id),
      removed: false,
    })),
  }));
  const dates = course.dates.map((d) => ({ key: d.id, ...d, removed: false, fromStored: true }));
  return { name: course.name, modules, dates, newFiles: [], nextKey: 1 };
}

// ── changing the draft ───────────────────────────────────────────────────────

function change(items, key, changes) {
  return items.map((item) => (item.key === key ? { ...item, ...changes } : item));
}

// Swaps an item with its neighbour. At either end, or without the item, nothing moves.
function shift(items, key, step) {
  const from = items.findIndex((item) => item.key === key);
  const to = from + step;
  if (from === -1 || to < 0 || to >= items.length) return items;
  const shifted = [...items];
  [shifted[from], shifted[to]] = [shifted[to], shifted[from]];
  return shifted;
}

function takeKey(draft) {
  return { key: `new-${draft.nextKey}`, nextKey: draft.nextKey + 1 };
}

function mapConcepts(draft, mapOne) {
  return {
    ...draft,
    modules: draft.modules.map((m) => ({ ...m, concepts: mapOne(m.concepts, m) })),
  };
}

export function renameCourse(draft, name) {
  return { ...draft, name };
}

// A new module joins every date that covers all the others, such as the final.
export function addModule(draft, name) {
  const { key, nextKey } = takeKey(draft);
  const kept = draft.modules.filter(isKept);
  const coversAll = (date) => kept.length > 0 && kept.every((m) => date.modules.includes(m.key));
  return {
    ...draft,
    nextKey,
    modules: [...draft.modules, { key, name, removed: false, concepts: [] }],
    dates: draft.dates.map((d) =>
      isKept(d) && coversAll(d) ? { ...d, modules: [...d.modules, key] } : d
    ),
  };
}

export function updateModule(draft, key, changes) {
  return { ...draft, modules: change(draft.modules, key, changes) };
}

export function shiftModule(draft, key, step) {
  return { ...draft, modules: shift(draft.modules, key, step) };
}

export function addConcept(draft, moduleKey, name, { difficulty = DEFAULT_DIFFICULTY, source } = {}) {
  const { key, nextKey } = takeKey(draft);
  const concept = { key, name, difficulty, finished: false, removed: false, source };
  const added = mapConcepts(draft, (concepts, m) =>
    m.key === moduleKey ? [...concepts, concept] : concepts
  );
  return { ...added, nextKey };
}

export function updateConcept(draft, key, changes) {
  return mapConcepts(draft, (concepts) => change(concepts, key, changes));
}

export function shiftConcept(draft, key, step) {
  return mapConcepts(draft, (concepts) => shift(concepts, key, step));
}

// Moves a topic to the end of another module.
export function moveConcept(draft, key, moduleKey) {
  const concept = draft.modules.flatMap((m) => m.concepts).find((c) => c.key === key);
  return mapConcepts(draft, (concepts, m) => {
    const others = concepts.filter((c) => c.key !== key);
    return m.key === moduleKey ? [...others, concept] : others;
  });
}

export function addDate(draft, fields = {}) {
  const { key, nextKey } = takeKey(draft);
  const blank = { type: 'exam', date: null, description: '', modules: [] };
  const date = { ...blank, ...fields, key, removed: false, fromStored: false };
  return { ...draft, nextKey, dates: [...draft.dates, date] };
}

export function updateDate(draft, key, changes) {
  return { ...draft, dates: change(draft.dates, key, changes) };
}

// Sets the day for some of the modules an assessment covers. Three undated quizzes can
// be three different quizzes, so the modules left out keep an undated one.
export function setDateFor(draft, key, date, moduleKeys) {
  const original = draft.dates.find((d) => d.key === key);
  const coversAll = coveredModules(draft, original).every((m) => moduleKeys.includes(m));
  if (coversAll) return updateDate(draft, key, { date });

  const { key: newKey, nextKey } = takeKey(draft);
  const { id: _id, ...fields } = original;
  const split = { ...fields, key: newKey, date, modules: moduleKeys };
  const rest = { ...original, modules: original.modules.filter((m) => !moduleKeys.includes(m)) };
  return {
    ...draft,
    nextKey,
    dates: draft.dates.flatMap((d) => (d.key === key ? [rest, split] : [d])),
  };
}

// ── reading the draft ────────────────────────────────────────────────────────

// The kept modules an assessment covers, in the order the modules are shown.
export function coveredModules(draft, date) {
  return draft.modules.filter((m) => isKept(m) && date.modules.includes(m.key)).map((m) => m.key);
}

export function needsModuleChoice(draft, date) {
  return !isRealDate(date.date) && coveredModules(draft, date).length > 1;
}

export function hasUpcomingDate(draft, moduleKey, today) {
  return draft.dates.some(
    (d) => isKept(d) && d.modules.includes(moduleKey) && isRealDate(d.date) && d.date > today
  );
}

// What to call an assessment: its description, else its type.
export function dateName({ description, type }, unnamed = 'this date') {
  return [description, type].find((text) => !isBlank(text)) ?? unnamed;
}

// The same inside a sentence, such as: Choose a module for "Quiz 2".
export function quotedDateName(date) {
  const name = dateName(date, null);
  return name ? `"${name}"` : 'this date';
}

function removedDateLabel(date) {
  const name = dateName(date, 'a date without a name');
  return isRealDate(date.date) ? `${name}, ${shortDate(date.date)}` : name;
}

// What has to be fixed before the draft can be saved.
export function problems(draft) {
  const modules = draft.modules.filter(isKept);
  const concepts = modules.flatMap((m) => m.concepts).filter(isKept);
  const hasBlankName = [draft, ...modules, ...concepts].some(({ name }) => isBlank(name));
  const uncovered = draft.dates.filter((d) => isKept(d) && coveredModules(draft, d).length === 0);

  return [
    ...(hasBlankName ? [NAME_PROBLEM] : []),
    ...uncovered.map((date) => `Choose a module for ${quotedDateName(date)}, or remove it.`),
  ];
}

// Stored topics the save would delete, including those in removed modules.
function removedConcepts(draft) {
  return draft.modules.flatMap((m) => m.concepts.filter((c) => c.id && (m.removed || c.removed)));
}

// What the student is asked to confirm. A date split off from a stored one has no id
// for the server, but removing it still loses something that was stored.
export function removals(draft) {
  const concepts = removedConcepts(draft);
  const finished = concepts.filter((c) => c.finished);
  return {
    finished: finished.map((c) => (isBlank(c.name) ? 'a topic without a name' : c.name)),
    unfinishedCount: concepts.length - finished.length,
    dates: draft.dates.filter((d) => d.fromStored && d.removed).map(removedDateLabel),
  };
}

// ── saving ───────────────────────────────────────────────────────────────────

const identity = ({ id, key }) => (id ? { id } : { key });

// The body of PUT /courses/:id/outline.
export function toRequest(draft, version, today) {
  return {
    version,
    today,
    name: draft.name,
    modules: draft.modules.filter(isKept).map((m) => ({
      ...identity(m),
      name: m.name,
      concepts: m.concepts
        .filter(isKept)
        .map((c) => ({ ...identity(c), name: c.name, difficulty: c.difficulty })),
    })),
    dates: draft.dates.filter(isKept).map((d) => ({
      ...identity(d),
      type: d.type,
      date: d.date,
      description: d.description,
      modules: coveredModules(draft, d),
    })),
    removedConcepts: removedConcepts(draft).map(({ id, finished }) => ({ id, finished })),
    removedDates: draft.dates.filter((d) => d.id && d.removed).map(({ id }) => id),
    newFiles: draft.newFiles,
  };
}

// The `outline` sent with a file, so that the file can be compared with the draft as it
// is now. Suggestions refer to the same keys.
export function toPreviewOutline(draft) {
  return {
    modules: draft.modules.filter(isKept).map((m) => ({
      key: m.key,
      name: m.name,
      concepts: m.concepts.filter(isKept).map(({ key, name }) => ({ key, name })),
    })),
    dates: draft.dates.filter(isKept).map((d) => ({
      key: d.key,
      type: d.type,
      date: d.date,
      description: d.description,
      modules: coveredModules(draft, d),
    })),
  };
}

export function isDirty(draft, course) {
  const body = (d) => JSON.stringify(toRequest(d));
  return body(draft) !== body(toDraft(course));
}
