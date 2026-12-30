import { useId, useState } from 'react';
import { dateWithYear, isRealDate } from '../lib/dashboard';
import { describeFiles, isSameName, pluralize } from '../lib/format';
import { coveredModules, dateName } from '../lib/outline';
import {
  choiceProblems,
  chosenCount,
  dateModules,
  initialChoices,
  isConceptUsed,
  isNamedDifferently,
  moduleOptions,
} from '../lib/suggestions';
import { ModuleChoices } from './EditorDates';
import PhotoNotice from './PhotoNotice';

export const SUGGESTIONS_TITLE_ID = 'file-suggestions-title';

const replaceAt = (list, index, value) => list.map((item, i) => (i === index ? value : item));

// "an exam", "a quiz"
const withArticle = (noun) => `${/^[aeiou]/i.test(noun) ? 'an' : 'a'} ${noun}`;

// "Module 2" for a module of the draft, "New module Graphs" for a suggested one.
function moduleLabel(draft, suggestions, key) {
  const number = draft.modules.filter((m) => !m.removed).findIndex((m) => m.key === key) + 1;
  if (number > 0) return `Module ${number}`;
  return `New module ${suggestions.modules.find((m) => m.key === key)?.name ?? ''}`;
}

function ShowButton({ what, shown, onChange }) {
  return (
    <button
      type="button"
      className="btn-secondary btn-secondary--small"
      aria-expanded={shown}
      aria-label={`${shown ? 'Hide' : 'Show'} ${what}`}
      onClick={() => onChange(!shown)}
    >
      {shown ? 'Hide' : 'Show'}
    </button>
  );
}

function CheckBox({ checked, partly = false, onChange, children }) {
  return (
    <label className="choice">
      <input
        type="checkbox"
        checked={checked}
        ref={(input) => { if (input) input.indeterminate = partly; }}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{children}</span>
    </label>
  );
}

// The file's topics that the course already has. The model can match different topics by
// mistake, so a pair with different names is always shown.
function MatchedTopics({ matched, draft }) {
  const [shown, setShown] = useState(false);
  const concepts = draft.modules.flatMap((m) => m.concepts);
  const pairs = matched.map(({ name, concept }) => ({
    name,
    yours: concepts.find((c) => c.key === concept)?.name.trim() || 'a topic without a name',
  }));
  const same = pairs.filter((p) => isSameName(p.name, p.yours));
  const renamed = pairs.filter((p) => !isSameName(p.name, p.yours));
  const one = same.length === 1;
  return (
    <>
      {same.length > 0 && (
        <div>
          <div className="suggestion-row">
            <p>
              {pluralize(same.length, 'topic')} {one ? 'is' : 'are'} already in your course. Nothing
              changes for {one ? 'it' : 'them'}.
            </p>
            <ShowButton what="matched topics" shown={shown} onChange={setShown} />
          </div>
          {shown && <MatchList pairs={same} />}
        </div>
      )}
      {renamed.length > 0 && (
        <div>
          <p>Matched under another name. Check these:</p>
          <MatchList pairs={renamed} />
          <p className="suggestion-hint">
            If one of them is a different topic, type it in after you close this panel.
          </p>
        </div>
      )}
    </>
  );
}

// What the file says, and what it was matched to in the draft. `detail` follows the name.
function MatchList({ pairs }) {
  return (
    <ul className="suggestion-list">
      {pairs.map(({ name, detail = '', yours }, i) => (
        <li key={i}>{`"${name}"${detail} → ${yours}`}</li>
      ))}
    </ul>
  );
}

// The two sides of a matched date. Types are added where they show the difference.
function datePair(theirs, yours, today) {
  const typesDiffer = !isSameName(theirs.type ?? '', yours.type ?? '');
  const typeOf = ({ type, description }) =>
    typesDiffer && type?.trim() && description?.trim() ? ` (${type})` : '';
  const name = dateName(theirs);
  const yourName = dateName(yours, 'a date without a name');
  const day = isRealDate(yours.date) ? `, ${dateWithYear(yours.date, today)}` : '';
  return {
    name,
    detail: isSameName(name, yourName) ? typeOf(theirs) : '',
    yours: `${yourName}${typeOf(yours)}${day}`,
  };
}

// Dates the course already has under another name, which the model may have matched by
// mistake.
function MatchedDates({ matchedDates, draft, today }) {
  if (matchedDates.length === 0) return null;
  const pairs = matchedDates.map((theirs) =>
    datePair(theirs, draft.dates.find((d) => d.key === theirs.key), today)
  );
  return (
    <div>
      <p>Matched to a date with another name. Check these:</p>
      <MatchList pairs={pairs} />
      <p className="suggestion-hint">
        If one of them is a different assessment, add it after you close this panel.
      </p>
    </div>
  );
}

// Such as: The file calls this "Quiz 4" (quiz).
function FileNameNote({ date, current }) {
  if (!current || !isNamedDifferently(date, current)) return null;
  const type = date.type?.trim();
  const description = date.description?.trim();
  let name = `"${description}"${type ? ` (${type})` : ''}`;
  if (!description) name = withArticle(type);
  return <p>The file calls this {name}.</p>;
}

// `topics` are { index, name, module, difficulty } of those that are surely new.
function NewTopics({ topics, choices, labelOf, onChange }) {
  const [shown, setShown] = useState(false);
  if (topics.length === 0) return null;
  const isTicked = ({ index }) => choices.concepts[index];
  const tick = (indexes, value) =>
    onChange({ ...choices, concepts: choices.concepts.map((c, i) => (indexes.includes(i) ? value : c)) });
  const all = topics.every(isTicked);
  return (
    <div>
      <div className="suggestion-row">
        <CheckBox
          checked={all}
          partly={!all && topics.some(isTicked)}
          onChange={(value) => tick(topics.map((t) => t.index), value)}
        >
          {pluralize(topics.length, 'new topic')}
        </CheckBox>
        <ShowButton what="new topics" shown={shown} onChange={setShown} />
      </div>
      {shown && (
        <ul className="suggestion-list">
          {topics.map((topic) => (
            <li key={topic.index}>
              <CheckBox checked={isTicked(topic)} onChange={(value) => tick([topic.index], value)}>
                {topic.name}
                <span className="choice__note">{labelOf(topic.module)}, difficulty {topic.difficulty}</span>
              </CheckBox>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ConflictChoice({ date, current, choice, today, onChange }) {
  const name = useId();
  const radio = (use, label) => (
    <label className="choice">
      <input type="radio" name={name} checked={choice.use === use} onChange={() => onChange({ ...choice, use })} />
      {label}
    </label>
  );
  return (
    <>
      {radio(false, `Keep ${dateWithYear(current.date, today)}`)}
      {radio(true, `Use ${dateWithYear(date.date, today)} from this file`)}
    </>
  );
}

// What adding a date means, such as "New quiz on Mar 1".
function dateQuestion(date, draft, today) {
  if (date.kind === 'fill') {
    return `Set the date to ${dateWithYear(date.date, today)} (you have no date yet)`;
  }
  const sameDay = draft.dates.find((d) => d.key === date.sameDayAs);
  if (sameDay) {
    const description = sameDay.description?.trim();
    const day = dateWithYear(sameDay.date, today);
    const existing = withArticle(sameDay.type?.trim() || 'assessment');
    return `You already have ${existing} on ${day}${description ? `: ${description}` : ''}. Add this one too?`;
  }
  const when = date.date ? `on ${dateWithYear(date.date, today)}` : 'without a date';
  return `New ${date.type?.trim() || 'assessment'} ${when}`;
}

// A suggested date, with the modules it is for when there is a choice.
function DateChoice({ index, suggestions, draft, choices, today, onChange }) {
  const date = suggestions.dates[index];
  const choice = choices.dates[index];
  const current = draft.dates.find((d) => d.key === date.key); // unless the date is new
  const name = dateName(current ?? date, 'A date without a name');

  function fields() {
    if (date.kind === 'conflict') {
      return <ConflictChoice date={date} current={current} choice={choice} today={today} onChange={onChange} />;
    }
    const keptKeys = draft.modules.filter((m) => !m.removed).map((m) => m.key);
    const options = moduleOptions(draft, suggestions, choices, index).map((m) => ({
      ...m,
      number: keptKeys.indexOf(m.key) + 1 || null, // a module from this file has none yet
    }));
    const asksModules = choice.use
      && (date.kind === 'new' || coveredModules(draft, current).length > 1);
    const toggle = (key) => onChange({
      ...choice,
      modules: choice.modules.includes(key)
        ? choice.modules.filter((k) => k !== key)
        : [...choice.modules, key],
    });
    const chooseAll = () =>
      onChange({ ...choice, modules: options.filter((m) => !m.disabled).map((m) => m.key) });
    return (
      <>
        <CheckBox checked={choice.use} onChange={(use) => onChange({ ...choice, use })}>
          {dateQuestion(date, draft, today)}
        </CheckBox>
        {asksModules && (
          <div className="suggestion-modules">
            <ModuleChoices
              modules={options}
              checkedKeys={dateModules(suggestions, choices, index)}
              onToggle={toggle}
            />
            {options.length > 1 && (
              <button
                type="button"
                className="btn-secondary btn-secondary--small"
                aria-label={`Choose all modules for ${name}`}
                onClick={chooseAll}
              >
                Choose all
              </button>
            )}
          </div>
        )}
      </>
    );
  }

  return (
    <fieldset className="module-fieldset">
      <legend>{name}</legend>
      <FileNameNote date={date} current={current} />
      {fields()}
    </fieldset>
  );
}

// What one file would add to the draft it was read with. The student picks what to use;
// `onAdd(choices)` gets the choices of lib/suggestions.js.
export default function FileSuggestions({ suggestions, draft, today, onAdd, onDiscard }) {
  const [choices, setChoices] = useState(() => initialChoices(suggestions));
  const { fileNames, matched, matchedDates, modules, concepts, dates } = suggestions;
  const fileName = describeFiles(fileNames);
  const labelOf = (key) => moduleLabel(draft, suggestions, key);
  const nothingNew = modules.length + concepts.length + dates.length === 0;
  const problems = choiceProblems(draft, suggestions, choices);

  // A topic whose suggested module is unticked has nowhere to go.
  const allTicked = { ...choices, concepts: concepts.map(() => true) };
  const topics = concepts
    .map((concept, index) => ({ ...concept, index }))
    .filter(({ index }) => isConceptUsed(suggestions, allTicked, index));
  const repeated = topics.filter((t) => t.alsoIn !== null);

  return (
    <section className="data-panel" aria-labelledby={SUGGESTIONS_TITLE_ID}>
      <h2 id={SUGGESTIONS_TITLE_ID} className="data-panel__title" tabIndex={-1}>
        From {fileName}
      </h2>
      <PhotoNotice fromImages={suggestions.fromImages} unreadable={suggestions.unreadableImages} />
      {nothingNew && <p>Nothing new was found in {fileName}.</p>}
      <MatchedTopics matched={matched} draft={draft} />
      <MatchedDates matchedDates={matchedDates} draft={draft} today={today} />

      {modules.map(({ key, name }, i) => (
        <CheckBox
          key={key}
          checked={choices.modules[i]}
          onChange={(value) => setChoices((c) => ({ ...c, modules: replaceAt(c.modules, i, value) }))}
        >
          New module: {name}
        </CheckBox>
      ))}
      <NewTopics
        topics={topics.filter((t) => t.alsoIn === null)}
        choices={choices}
        labelOf={labelOf}
        onChange={setChoices}
      />
      {repeated.map(({ index, name, module, difficulty, alsoIn }) => (
        <CheckBox
          key={index}
          checked={choices.concepts[index]}
          onChange={(value) => setChoices((c) => ({ ...c, concepts: replaceAt(c.concepts, index, value) }))}
        >
          &quot;{name}&quot; is also in {labelOf(alsoIn)}. Add it here too?
          <span className="choice__note">{labelOf(module)}, difficulty {difficulty}</span>
        </CheckBox>
      ))}
      {dates.map((_, i) => (
        <DateChoice
          key={i}
          index={i}
          suggestions={suggestions}
          draft={draft}
          choices={choices}
          today={today}
          onChange={(value) => setChoices((c) => ({ ...c, dates: replaceAt(c.dates, i, value) }))}
        />
      ))}

      <div className="editor-blockers" role="status">
        {problems.map((text, i) => <p key={i}>{text}</p>)}
      </div>
      <div className="data-panel__actions">
        <button type="button" className="btn-secondary" onClick={onDiscard}>
          {nothingNew ? 'Close' : 'Discard'}
        </button>
        {!nothingNew && (
          <button
            type="button"
            className="btn-primary"
            disabled={problems.length > 0 || chosenCount(suggestions, choices) === 0}
            onClick={() => onAdd(choices)}
          >
            Add to draft
          </button>
        )}
      </div>
    </section>
  );
}
