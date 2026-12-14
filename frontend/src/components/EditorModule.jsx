import {
  addConcept,
  moveConcept,
  shiftConcept,
  shiftModule,
  updateConcept,
  updateModule,
} from '../lib/outline';
import { pluralize } from '../lib/format';
import { MoveButtons, RemoveButton } from './EditorControls';

const DIFFICULTIES = [1, 2, 3, 4, 5];

function TopicFields({ concept, name, position, moduleNumber, isFirst, isLast, otherModules, edit }) {
  const { key } = concept;
  return (
    <>
      <input
        type="text"
        id={`${key}-name`}
        className="topic__name"
        aria-label={`Name of topic ${position} in module ${moduleNumber}`}
        value={concept.name}
        onChange={(e) => edit((d) => updateConcept(d, key, { name: e.target.value }))}
      />
      <div className="topic__controls">
        <label className="topic__difficulty">
          <span aria-hidden="true">Difficulty</span>
          <select
            aria-label={`Difficulty of ${name}`}
            value={concept.difficulty}
            onChange={(e) =>
              edit((d) => updateConcept(d, key, { difficulty: Number(e.target.value) }))}
          >
            {DIFFICULTIES.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        {otherModules.length > 0 && (
          <select
            id={`${key}-move`}
            className="topic__move"
            aria-label={`Move ${name} to another module`}
            value=""
            onChange={(e) => edit((d) => moveConcept(d, key, e.target.value), [`${key}-move`])}
          >
            <option value="" disabled>Move to…</option>
            {otherModules.map((m) => (
              <option key={m.key} value={m.key}>{m.number}. {m.name}</option>
            ))}
          </select>
        )}
        <MoveButtons
          id={key}
          name={name}
          isFirst={isFirst}
          isLast={isLast}
          onMove={(step, focusIds) => edit((d) => shiftConcept(d, key, step), focusIds)}
        />
      </div>
    </>
  );
}

function Topic({ concept, edit, ...fields }) {
  const name = concept.name.trim() || 'this topic';
  return (
    <li className="topic">
      <span className="topic__finished">
        {concept.finished && (
          <>
            <span aria-hidden="true">✓</span>
            <span className="sr-only">Finished</span>
          </>
        )}
      </span>
      {concept.removed ? (
        <s className="removed-name">{name}</s>
      ) : (
        <TopicFields concept={concept} name={name} edit={edit} {...fields} />
      )}
      {concept.source && <span className="topic__source">from {concept.source}</span>}
      <RemoveButton
        name={concept.name.trim() ? `topic ${name}` : name}
        removed={concept.removed}
        compact
        onChange={(removed) => edit((d) => updateConcept(d, concept.key, { removed }))}
      />
    </li>
  );
}

function ModuleNotes({ module, hasUpcomingDate }) {
  return (
    <>
      {module.concepts.every((c) => c.removed) && (
        <p className="editor-note">No topics yet. Add a file, or type them in.</p>
      )}
      {!hasUpcomingDate && (
        <p className="editor-note">
          No upcoming date covers this module, so its topics are planned last.
        </p>
      )}
    </>
  );
}

// `number` counts kept modules only. `edit(change, focusIds)` changes the draft.
export default function EditorModule({
  module,
  number,
  isFirst,
  isLast,
  otherModules,
  hasUpcomingDate,
  nextKey,
  edit,
}) {
  const { key, removed, concepts } = module;
  const name = module.name.trim() || 'this module';
  const label = module.name.trim() ? `module ${name}` : name;

  return (
    <section className="module-card" aria-label={removed ? `Removed module ${name}` : `Module ${number}`}>
      <div className="module-card__head">
        {removed ? (
          <s className="removed-name">
            {name} ({pluralize(concepts.length, 'topic')})
          </s>
        ) : (
          <>
            <h2>Module {number}</h2>
            <input
              type="text"
              id={`${key}-name`}
              aria-label={`Name of module ${number}`}
              value={module.name}
              onChange={(e) => edit((d) => updateModule(d, key, { name: e.target.value }))}
            />
            <MoveButtons
              id={key}
              name={label}
              isFirst={isFirst}
              isLast={isLast}
              onMove={(step, focusIds) => edit((d) => shiftModule(d, key, step), focusIds)}
            />
          </>
        )}
        <RemoveButton
          name={label}
          removed={removed}
          onChange={(value) => edit((d) => updateModule(d, key, { removed: value }))}
        />
      </div>

      {!removed && (
        <>
          <ModuleNotes module={module} hasUpcomingDate={hasUpcomingDate} />
          <ul className="topic-list">
            {concepts.map((concept, i) => (
              <Topic
                key={concept.key}
                concept={concept}
                position={i + 1}
                moduleNumber={number}
                isFirst={i === 0}
                isLast={i === concepts.length - 1}
                otherModules={otherModules}
                edit={edit}
              />
            ))}
          </ul>
          <button
            type="button"
            className="btn-secondary"
            aria-label={`Add a topic to ${name}`}
            onClick={() => edit((d) => addConcept(d, key, ''), [`new-${nextKey}-name`])}
          >
            + Add a topic
          </button>
        </>
      )}
    </section>
  );
}
