// What a file could add to a course, and what the student chose of it. Pure — no React,
// no I/O. Unit-tested in suggestions.test.js.
//
// `suggestions` is the answer of POST /courses/:id/files/preview (docs/API.md).
// choices = { modules: [bool], concepts: [bool], dates: [{ use, modules: [key] }] },
// each list in the order of the suggestions. Modules the file would add have add-… keys
// until applySuggestions gives them keys of the draft.

import { describeFiles, isSameName } from './format';
import {
  addConcept,
  addDate,
  addModule,
  coveredModules,
  quotedDateName,
  setDateFor,
  updateDate,
} from './outline';

// Ticks what is new. Anything that could be a repeat or a wrong match, or would replace a
// date the student already has, is left for them to decide.
export function initialChoices({ modules, concepts, dates }) {
  return {
    modules: modules.map(() => true),
    concepts: concepts.map((c) => c.alsoIn === null),
    dates: dates.map((d) => ({
      use: (d.kind === 'fill' && !d.typeDiffers) || (d.kind === 'new' && d.sameDayAs === null),
      modules: d.modules ?? [],
    })),
  };
}

// Whether the file gives a type or description that isn't the one of your date. One it
// leaves out says nothing. The server uses the same rule for `matchedDates`.
export function isNamedDifferently(theirs, yours) {
  return [theirs.type, theirs.description].some((text, i) => {
    const own = [yours.type, yours.description][i];
    return Boolean(text?.trim()) && !isSameName(text, own ?? '');
  });
}

// False only for a suggested module that is unticked.
function isModuleAvailable({ modules }, choices, key) {
  const index = modules.findIndex((m) => m.key === key);
  return index === -1 || choices.modules[index];
}

export function isConceptUsed(suggestions, choices, index) {
  const { module } = suggestions.concepts[index];
  return choices.concepts[index] && isModuleAvailable(suggestions, choices, module);
}

// Other ticked suggestions that date the same undated assessment.
function otherFills({ dates }, choices, index) {
  const { kind, key } = dates[index];
  if (kind !== 'fill') return [];
  return dates.flatMap((d, i) =>
    i !== index && d.kind === 'fill' && d.key === key && choices.dates[i].use ? [i] : []
  );
}

// The modules a date would get. One module of an undated assessment can have one date
// only, so the first ticked suggestion that claims it wins.
export function dateModules(suggestions, choices, index) {
  const taken = otherFills(suggestions, choices, index)
    .filter((i) => i < index)
    .flatMap((i) => dateModules(suggestions, choices, i));
  return choices.dates[index].modules.filter(
    (key) => !taken.includes(key) && isModuleAvailable(suggestions, choices, key)
  );
}

// The modules the student can choose for a date, as [{ key, name, disabled }].
export function moduleOptions(draft, suggestions, choices, index) {
  const date = suggestions.dates[index];
  const kept = draft.modules.filter((m) => !m.removed);
  if (date.kind === 'fill') {
    const covered = coveredModules(draft, draft.dates.find((d) => d.key === date.key));
    const taken = otherFills(suggestions, choices, index)
      .flatMap((i) => dateModules(suggestions, choices, i));
    return kept
      .filter((m) => covered.includes(m.key))
      .map(({ key, name }) => ({ key, name, disabled: taken.includes(key) }));
  }
  const added = suggestions.modules.filter((_, i) => choices.modules[i]);
  return [...kept, ...added].map(({ key, name }) => ({ key, name, disabled: false }));
}

// What has to be answered before the choices can be added.
export function choiceProblems(draft, suggestions, choices) {
  return suggestions.dates.flatMap((date, i) => {
    if (!choices.dates[i].use || date.kind === 'conflict') return [];
    if (dateModules(suggestions, choices, i).length > 0) return [];
    const named = date.kind === 'fill' ? draft.dates.find((d) => d.key === date.key) : date;
    return [`Choose a module for ${quotedDateName(named)}, or untick it.`];
  });
}

export function chosenCount(suggestions, choices) {
  const concepts = suggestions.concepts.filter((_, i) => isConceptUsed(suggestions, choices, i));
  const modules = choices.modules.filter(Boolean);
  const dates = choices.dates.filter((d) => d.use);
  return concepts.length + modules.length + dates.length;
}

// Adds the chosen suggestions to the draft. Existing dates come first: a new module
// joins every date that covers all the others, so adding it earlier would leave it with
// an undated copy of an assessment the file has just dated.
export function applySuggestions(draft, suggestions, choices) {
  const chosenDates = suggestions.dates
    .map((d, i) => ({ ...d, modules: dateModules(suggestions, choices, i) }))
    .filter((_, i) => choices.dates[i].use);
  const ofKind = (kind) => chosenDates.filter((d) => d.kind === kind);
  const source = describeFiles(suggestions.fileNames);
  const keys = new Map(); // add-… key → key in the draft
  const keyOf = (key) => keys.get(key) ?? key;

  let next = draft;
  for (const { key, date, modules } of ofKind('fill')) next = setDateFor(next, key, date, modules);
  for (const { key, date } of ofKind('conflict')) next = updateDate(next, key, { date });
  suggestions.modules.forEach(({ key, name }, i) => {
    if (!choices.modules[i]) return;
    next = addModule(next, name);
    keys.set(key, next.modules.at(-1).key);
  });
  suggestions.concepts.forEach(({ module, name, difficulty }, i) => {
    if (!isConceptUsed(suggestions, choices, i)) return;
    next = addConcept(next, keyOf(module), name, { difficulty, source });
  });
  for (const { type, date, description, modules } of ofKind('new')) {
    next = addDate(next, { type, date, description, modules: modules.map(keyOf) });
  }
  return { ...next, newFiles: [...next.newFiles, ...suggestions.fileNames] };
}
