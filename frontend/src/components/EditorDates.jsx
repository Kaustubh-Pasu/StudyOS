import { useState } from 'react';
import { isRealDate, shortDate } from '../lib/dashboard';
import { pluralize } from '../lib/format';
import {
  addDate,
  coveredModules,
  dateName,
  needsModuleChoice,
  quotedDateName,
  setDateFor,
  updateDate,
} from '../lib/outline';
import { RemoveButton } from './EditorControls';

const TYPES = ['quiz', 'exam', 'midterm', 'final', 'assignment'];

const toggled = (keys, key) =>
  keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key];

function TypeSelect({ id, name, type, onChange }) {
  const options = TYPES.includes(type) ? TYPES : [type ?? '', ...TYPES];
  return (
    <select
      id={id}
      className="date-item__type"
      aria-label={`Type of ${name}`}
      value={type ?? ''}
      onChange={(e) => onChange(e.target.value)}
    >
      {options.map((option) => (
        <option key={option} value={option}>{option || 'No type'}</option>
      ))}
    </select>
  );
}

// `modules` are { key, name, number, disabled? }. One without a number comes from a file
// that isn't added yet.
export function ModuleChoices({ modules, checkedKeys, onToggle }) {
  return (
    <div className="module-choices">
      {modules.map((m) => (
        <label key={m.key} className="choice">
          <input
            type="checkbox"
            checked={checkedKeys.includes(m.key)}
            disabled={m.disabled}
            onChange={() => onToggle(m.key)}
          />
          {m.number ? `${m.number}. ${m.name}` : `${m.name} (new)`}
        </label>
      ))}
    </div>
  );
}

// Which of its modules a new date is for, when an undated assessment covers several.
function DateQuestion({ date, pending, modules, onToggle, onApply, onCancel }) {
  const ticked = modules.map((m) => m.key).filter((key) => pending.modules.includes(key));
  return (
    <fieldset className="module-fieldset module-fieldset--question">
      <legend>Which modules does {quotedDateName(date)} on {shortDate(pending.date)} cover?</legend>
      <p>Modules you leave out keep one without a date.</p>
      <ModuleChoices modules={modules} checkedKeys={ticked} onToggle={onToggle} />
      <div className="editor-buttons">
        <button type="button" className="btn-secondary" onClick={() => onApply(modules.map((m) => m.key))}>
          Use for all {pluralize(modules.length, 'module')}
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={ticked.length === 0}
          onClick={() => onApply(ticked)}
        >
          Use for the ticked modules
        </button>
        <button type="button" className="btn-secondary" onClick={onCancel}>
          Cancel this date
        </button>
      </div>
    </fieldset>
  );
}

function dateNote(date, today) {
  if (!isRealDate(date.date)) {
    return date.date ? `No date yet. The syllabus says "${date.date}".` : 'No date yet.';
  }
  return date.date < today ? 'This date has passed. Is the year right?' : null;
}

function coverageText(modules, covered) {
  if (covered.length === 0) return 'none';
  return covered.length === modules.length ? 'all' : covered.map((m) => m.number).join(', ');
}

// `pending` is a typed date that isn't in the draft yet: its year is half typed, or
// the student still has to say which modules it is for.
function DateFields({ date, number, storedDate, draft, modules, today, pending, onPending, edit }) {
  const [choosing, setChoosing] = useState(false);
  const name = dateName(date);
  const coveredKeys = coveredModules(draft, date);
  const covered = modules.filter((m) => coveredKeys.includes(m.key));
  const choicesOpen = choosing || covered.length === 0;
  // An undated assessment from the syllabus can stand for several; one the student
  // dated or added is a single one.
  const storedUndated = storedDate !== undefined && !isRealDate(storedDate);
  const shownDate = pending?.date ?? (isRealDate(date.date) ? date.date : '');
  const note = pending ? null : dateNote(date, today);
  const dateId = `${date.key}-date`;

  const update = (changes) => edit((d) => updateDate(d, date.key, changes));

  function handleDate(value) {
    const mustAsk = storedUndated && needsModuleChoice(draft, date);
    if (value !== '' && (mustAsk || !isRealDate(value))) {
      onPending({ date: value, modules: pending?.modules ?? [] });
      return;
    }
    onPending(null);
    // Clearing the field brings back what the syllabus said, such as "TBD".
    update({ date: value || (storedUndated ? storedDate : null) });
  }

  function applyDate(moduleKeys) {
    edit((d) => setDateFor(d, date.key, pending.date, moduleKeys), [dateId]);
    onPending(null);
  }

  function cancelDate() {
    onPending(null);
    edit((d) => d, [dateId]);
  }

  function handleModule(key) {
    setChoosing(true);
    update({ modules: toggled(date.modules, key) });
  }

  return (
    <div className="date-item__body">
      <div className="date-item__fields">
        <TypeSelect
          id={`${date.key}-type`}
          name={name}
          type={date.type}
          onChange={(type) => update({ type })}
        />
        <input
          type="date"
          id={dateId}
          aria-label={`Date of ${name}`}
          value={shownDate}
          onChange={(e) => handleDate(e.target.value)}
        />
        <input
          type="text"
          className="date-item__description"
          aria-label={`Description of date ${number}`}
          placeholder="Description"
          value={date.description ?? ''}
          onChange={(e) => update({ description: e.target.value })}
        />
        <button
          type="button"
          className="btn-secondary date-item__modules"
          aria-expanded={choicesOpen}
          aria-label={`Modules: ${coverageText(modules, covered)}. Change the modules of ${name}`}
          disabled={covered.length === 0}
          onClick={() => setChoosing(!choicesOpen)}
        >
          Modules: {coverageText(modules, covered)}
        </button>
      </div>
      {note && <p className="editor-note">{note}</p>}
      {pending && isRealDate(pending.date) && (
        <DateQuestion
          date={date}
          pending={pending}
          modules={covered}
          onToggle={(key) => onPending({ ...pending, modules: toggled(pending.modules, key) })}
          onApply={applyDate}
          onCancel={cancelDate}
        />
      )}
      {choicesOpen && (
        <fieldset className="module-fieldset">
          <legend>Modules for {name}</legend>
          <ModuleChoices modules={modules} checkedKeys={coveredKeys} onToggle={handleModule} />
        </fieldset>
      )}
    </div>
  );
}

// `modules` are the kept ones, as { key, number, name }. `storedDates` maps the id of
// each stored assessment to its date. `edit(change, focusIds)` changes the draft.
export default function EditorDates({
  draft,
  modules,
  storedDates,
  today,
  pendingDates,
  onPendingDate,
  edit,
}) {
  return (
    <section className="card editor-dates" aria-labelledby="editor-dates-title">
      <h2 id="editor-dates-title">Dates</h2>
      {draft.dates.length === 0 && <p className="editor-note">No quizzes, exams or assignments yet.</p>}
      <ul className="date-list">
        {draft.dates.map((date, i) => (
          <li key={date.key} className="date-item">
            {date.removed ? (
              <s className="removed-name">{dateName(date)}</s>
            ) : (
              <DateFields
                date={date}
                number={i + 1}
                storedDate={storedDates.get(date.id)}
                draft={draft}
                modules={modules}
                today={today}
                pending={pendingDates[date.key]}
                onPending={(pending) => onPendingDate(date.key, pending)}
                edit={edit}
              />
            )}
            <RemoveButton
              name={dateName(date)}
              removed={date.removed}
              compact
              onChange={(removed) => edit((d) => updateDate(d, date.key, { removed }))}
            />
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="btn-secondary"
        onClick={() => edit(addDate, [`new-${draft.nextKey}-type`])}
      >
        + Add a date
      </button>
    </section>
  );
}
