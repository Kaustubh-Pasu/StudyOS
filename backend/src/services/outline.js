const crypto = require('crypto');
const { RequestError } = require('../lib/errors');
const { isValidDate } = require('../lib/dates');

// The rules of the course editor: which version a student is editing, how dates
// are shown, whether a save is safe, and whether it changes the plan. Pure: no
// I/O and no clock. `course` is always a course as db/courses.js returns it.

const UNREADABLE = "This course couldn't be read. Nothing was changed.";
const NAME_NEEDED = 'Every course, module and topic needs a name.';

// ── reading ──────────────────────────────────────────────────────────────────

// Changes whenever anything the editor saves changes, and only then. Progress
// and the plan are not part of it.
function outlineVersion({ name, modules }) {
  const outline = [
    name,
    modules.map((mod) => [
      mod.id,
      mod.name,
      mod.concepts.map((c) => [c.id, c.name, c.difficulty]),
      mod.assessmentDates.map(rowKey),
    ]),
  ];
  return crypto.createHash('sha256').update(JSON.stringify(outline)).digest('hex');
}

function rowKey({ type, date, description }) {
  return JSON.stringify([type, date, description]);
}

// Each assessment once, with the modules it covers. Storage keeps one row per
// module. Equal rows in one module stay apart: the first copies of every module
// are grouped together, then the second copies. The ids depend on the order of
// the rows, so they are only valid for one outlineVersion.
function groupDates(course) {
  const groups = new Map();
  for (const mod of course.modules) {
    const copies = new Map();
    for (const { type, date, description } of mod.assessmentDates) {
      const row = rowKey({ type, date, description });
      const copy = (copies.get(row) ?? 0) + 1;
      copies.set(row, copy);
      const key = `${copy} ${row}`;
      if (!groups.has(key)) {
        groups.set(key, { id: `D${groups.size + 1}`, type, date, description, modules: [] });
      }
      groups.get(key).modules.push(mod.id);
    }
  }
  return [...groups.values()];
}

// ── checking a save ──────────────────────────────────────────────────────────

// Returns the name, modules and new file names to store, or throws a RequestError. Nothing that
// is stored can disappear unless the save lists it as removed.
function checkOutline(course, finishedIds, body) {
  const stored = {
    modules: new Map(course.modules.map((mod) => [mod.id, mod])),
    concepts: new Map(course.modules.flatMap((mod) => mod.concepts).map((c) => [c.id, c])),
    dates: new Map(groupDates(course).map((date) => [date.id, date])),
  };
  requireThat(isObject(body), UNREADABLE);
  for (const list of [body.modules, body.dates, body.removedConcepts, body.removedDates]) {
    requireThat(Array.isArray(list), UNREADABLE);
  }

  const refs = createRefs(stored);
  const name = checkName(body.name);
  const modules = body.modules.map((mod) => checkModule(mod, refs));
  const moduleRefs = new Set(modules.map((mod) => mod.ref));
  const dates = body.dates.map((date) => checkDate(date, refs, stored, moduleRefs));
  checkRemovedConcepts(body.removedConcepts, refs.kept, stored, finishedIds);
  checkRemovedDates(body.removedDates, refs.kept, stored);

  return {
    name,
    newFiles: checkNewFiles(body.newFiles),
    modules: modules.map(({ ref, ...mod }) => ({ ...mod, assessmentDates: rowsFor(ref, dates) })),
  };
}

function requireThat(condition, message, status) {
  if (!condition) throw new RequestError(message, status);
}

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTextOrNull(value) {
  return value === null || typeof value === 'string';
}

function checkName(name) {
  requireThat(typeof name === 'string' && name.trim() !== '', NAME_NEEDED);
  return name.trim();
}

function checkNewFiles(names = []) {
  requireThat(Array.isArray(names), UNREADABLE);
  return names.map((name) => {
    requireThat(typeof name === 'string' && name.trim() !== '', UNREADABLE);
    return name.trim();
  });
}

// Tracks which stored ids and new keys a save has used. `claim` returns the
// item's reference: a stored `id`, or a `key` the editor made up for a new item.
function createRefs(stored) {
  const kept = { modules: new Set(), concepts: new Set(), dates: new Set() };
  const keys = new Set();

  function claim(kind, item) {
    requireThat(isObject(item), UNREADABLE);
    const { id, key } = item;
    requireThat((id === undefined) !== (key === undefined), UNREADABLE);
    if (id !== undefined) {
      requireThat(stored[kind].has(id) && !kept[kind].has(id), UNREADABLE);
      kept[kind].add(id);
      return id;
    }
    requireThat(typeof key === 'string' && key !== '' && !keys.has(key), UNREADABLE);
    requireThat(!stored[kind].has(key), UNREADABLE);
    keys.add(key);
    return key;
  }

  return { kept, claim };
}

// New items get their id when they are stored, so they carry none here.
function withId({ id }, fields) {
  return id === undefined ? fields : { id, ...fields };
}

function checkModule(mod, refs) {
  const ref = refs.claim('modules', mod);
  const name = checkName(mod.name);
  requireThat(Array.isArray(mod.concepts), UNREADABLE);
  return { ref, ...withId(mod, { name, concepts: mod.concepts.map((c) => checkConcept(c, refs)) }) };
}

function checkConcept(concept, refs) {
  refs.claim('concepts', concept);
  const { difficulty } = concept;
  const name = checkName(concept.name);
  requireThat(
    Number.isInteger(difficulty) && difficulty >= 1 && difficulty <= 5,
    `"${name}" needs a difficulty from 1 to 5.`
  );
  return withId(concept, { name, difficulty });
}

// `moduleRefs` are the ids and keys of the modules in this save.
function checkDate(item, refs, stored, moduleRefs) {
  refs.claim('dates', item);
  const { id, type, date, description, modules } = item;
  requireThat(isTextOrNull(type) && isTextOrNull(date) && isTextOrNull(description), UNREADABLE);
  // Text such as "TBD" may stay on a date that already had it.
  const unchanged = id !== undefined && date === stored.dates.get(id).date;
  requireThat(date === null || unchanged || isValidDate(date), `"${date}" isn't a real date.`);
  requireThat(Array.isArray(modules) && modules.length > 0, 'Every date needs at least one module.');
  requireThat(new Set(modules).size === modules.length, UNREADABLE);
  requireThat(modules.every((ref) => moduleRefs.has(ref)), UNREADABLE);
  return { row: { type, date, description }, modules };
}

function rowsFor(moduleRef, dates) {
  return dates.filter((date) => date.modules.includes(moduleRef)).map((date) => ({ ...date.row }));
}

function checkRemovedConcepts(removed, kept, stored, finishedIds) {
  const listed = new Set();
  for (const item of removed) {
    requireThat(isObject(item) && typeof item.finished === 'boolean', UNREADABLE);
    requireThat(stored.concepts.has(item.id), UNREADABLE);
    requireThat(!kept.concepts.has(item.id) && !listed.has(item.id), UNREADABLE);
    listed.add(item.id);
    requireThat(
      item.finished || !finishedIds.has(item.id),
      `"${stored.concepts.get(item.id).name}" was finished after you opened this page. ` +
        'Load the latest version and make your changes again.',
      409
    );
  }
  for (const { id, name } of stored.concepts.values()) {
    requireThat(
      kept.concepts.has(id) || listed.has(id),
      `"${name}" is missing from this save. Nothing was changed.`
    );
  }
}

function checkRemovedDates(removed, kept, stored) {
  const listed = new Set(removed);
  requireThat(listed.size === removed.length, UNREADABLE);
  for (const id of listed) requireThat(stored.dates.has(id) && !kept.dates.has(id), UNREADABLE);
  for (const id of stored.dates.keys()) {
    requireThat(
      kept.dates.has(id) || listed.has(id),
      'A date is missing from this save. Nothing was changed.'
    );
  }
}

// ── replanning ───────────────────────────────────────────────────────────────

// Compares topics per module, not as one list: moving a topic over a module
// boundary can keep the overall order and still change its deadline.
function needsReplan(before, after) {
  return planInputs(before) !== planInputs(after);
}

function planInputs({ modules }) {
  return JSON.stringify(
    modules.map((mod) => [
      mod.id,
      mod.concepts.map((c) => [c.id, c.difficulty]),
      mod.assessmentDates.map((row) => row.date).filter(isValidDate).sort(),
    ])
  );
}

module.exports = { outlineVersion, groupDates, checkOutline, needsReplan };
