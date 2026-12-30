import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { requestJSON, sendJSON } from '../lib/api';
import { dateWithYear, toDateStr } from '../lib/dashboard';
import { joinNames, pluralize } from '../lib/format';
import { localToday } from '../lib/today';
import {
  addModule,
  hasUpcomingDate,
  isDirty,
  problems,
  quotedDateName,
  removals,
  renameCourse,
  toDraft,
  toRequest,
} from '../lib/outline';
import { mayMoveFocus } from '../lib/focus';
import { applySuggestions } from '../lib/suggestions';
import AddFile from './AddFile';
import ConfirmPanel from './ConfirmPanel';
import EditorDates from './EditorDates';
import EditorModule from './EditorModule';
import FileSuggestions, { SUGGESTIONS_TITLE_ID } from './FileSuggestions';
import PhotoNotice from './PhotoNotice';
import PlanWarning from './PlanWarning';
import WizardSteps from './WizardSteps';

const CONFLICT = 409;
const MESSAGE_ID = 'editor-message';
const SAVE_ID = 'editor-save';
const ADD_FILES_ID = 'editor-add-files';

const SAVED_TEXT = {
  updated: 'Saved. Your plan was updated.',
  unchanged: 'Saved.',
  needs_setup: 'Saved. Finish setup to plan this course.',
};

function RemovalSummary({ finished, unfinishedCount, dates }) {
  return (
    <>
      {finished.length > 0 && (
        <p>
          {pluralize(finished.length, 'finished topic')} will be deleted, along with{' '}
          {finished.length === 1 ? 'its' : 'their'} progress: {finished.join(', ')}. This can&apos;t
          be undone.
        </p>
      )}
      {unfinishedCount > 0 && (
        <p>{pluralize(unfinishedCount, 'unfinished topic')} will also be deleted.</p>
      )}
      {dates.length > 0 && (
        <p>{pluralize(dates.length, 'date')} will be removed: {dates.join('; ')}.</p>
      )}
    </>
  );
}

// The files the course was read from, and those whose suggestions aren't saved yet.
function FileList({ files, newFiles, today }) {
  if (files.length + newFiles.length === 0) return null;
  const addedOn = (file) => dateWithYear(toDateStr(new Date(file.addedAt)), today);
  return (
    <div className="editor-files">
      <span aria-hidden="true">Files:</span>
      <ul aria-label="Files">
        {files.map((file, i) => <li key={i}>{file.name} · {addedOn(file)}</li>)}
        {newFiles.map((name, i) => <li key={`new-${i}`}>{name} · not saved yet</li>)}
      </ul>
    </div>
  );
}

// Names the modules of a new syllabus that came without topics.
function EmptyModulesNotice({ modules }) {
  const empty = modules.filter((m) => m.id && !m.removed && m.concepts.every((c) => c.removed));
  if (empty.length === 0) return null;
  const names = empty.map((m) => m.name.trim() || 'a module without a name');
  return (
    <p className="editor-notice">
      No topics were found for {joinNames(names)}. Add a file that covers{' '}
      {empty.length === 1 ? 'it' : 'them'}, or type them in.
    </p>
  );
}

// Corrects a course: the review after an upload, and any later edit. Nothing is stored
// until Save, which sends the whole draft (lib/outline.js) at once.
export default function CourseEditor({ course: openedCourse, onSaved, onClose, onDirtyChange, onSetup }) {
  const [course, setCourse] = useState(openedCourse); // as last loaded or saved
  const [draft, setDraft] = useState(() => toDraft(openedCourse));
  const [pendingDates, setPendingDates] = useState({}); // see DateFields
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState(null); // { message, conflict }
  const [result, setResult] = useState(null); // { text, plan?, warnings? } of the last request
  const [addingFile, setAddingFile] = useState(false); // the panel to choose a file is open
  const [reading, setReading] = useState(false);
  const [fileWaiting, setFileWaiting] = useState(false); // chosen in the panel, not read yet
  const [suggestions, setSuggestions] = useState(null); // from the file just read
  const focusIds = useRef([]);
  const filePanelRef = useRef(null);

  const today = localToday();
  const coursePath = `/courses/${encodeURIComponent(course.courseId)}`;
  const firstReview = !course.confirmedAt;
  const unfinishedDates = draft.dates.filter((d) => !d.removed && pendingDates[d.key]);
  // Suggestions refer to the draft that was sent, so it can't change until they are used.
  const locked = reading || suggestions !== null;
  const dirty = locked || unfinishedDates.length > 0 || isDirty(draft, course);
  const blockers = locked
    ? [reading ? 'Stop reading, or wait for the suggestions.' : 'Add or discard the suggestions first.']
    : [
        ...problems(draft),
        ...unfinishedDates.map((d) => `Finish setting the date of ${quotedDateName(d)}.`),
        ...(fileWaiting ? ['Read the file or close the panel first.'] : []),
      ];
  const removed = removals(draft);
  const keptModules = draft.modules
    .filter((m) => !m.removed)
    .map(({ key, name }, i) => ({ key, name, number: i + 1 }));
  const storedDates = new Map(course.dates.map((d) => [d.id, d.date]));

  useEffect(() => onDirtyChange(dirty), [dirty]);
  useEffect(() => () => onDirtyChange(false), []);

  // Puts keyboard focus on the first control asked for that can take it, once it is
  // on screen.
  useLayoutEffect(() => {
    const target = focusIds.current
      .map((id) => document.getElementById(id))
      .find((element) => element && !element.matches(':disabled'));
    focusIds.current = [];
    target?.focus();
  });

  function edit(change, focusNext = []) {
    focusIds.current = focusNext;
    setDraft(change);
    setResult(null);
  }

  function changePendingDate(key, pending) {
    setPendingDates((prev) => ({ ...prev, [key]: pending }));
    setResult(null);
  }

  function showCourse(latest) {
    setCourse(latest);
    setDraft(toDraft(latest));
    setPendingDates({});
  }

  // Runs one request with the screen locked, then moves focus to its message.
  async function run(request) {
    setBusy(true);
    setResult(null);
    try {
      await request();
      setError(null);
    } catch (err) {
      setError((prev) => ({
        message: err.message,
        conflict: err.status === CONFLICT || Boolean(prev?.conflict),
      }));
    } finally {
      focusIds.current = [MESSAGE_ID];
      setBusy(false);
    }
  }

  function save() {
    setConfirming(false);
    run(async () => {
      const body = toRequest(draft, course.version, localToday()); // it may be past midnight by now
      const saved = await sendJSON(`${coursePath}/outline`, 'PUT', body, 'Failed to save this course.');
      showCourse(saved.course);
      setResult({ text: SAVED_TEXT[saved.plan], plan: saved.plan, warnings: saved.warnings });
      onSaved(saved.course, { firstReview });
    });
  }

  function handleSave() {
    if (removed.finished.length > 0 || removed.dates.length > 0) setConfirming(true);
    else save();
  }

  function loadLatest() {
    run(async () => {
      showCourse(await requestJSON(coursePath, undefined, 'Failed to load this course.'));
      setResult({ text: 'Latest version loaded.' });
    });
  }

  function showSuggestions(found) {
    if (mayMoveFocus(filePanelRef.current)) focusIds.current = [SUGGESTIONS_TITLE_ID];
    setReading(false);
    setSuggestions(found);
  }

  function closeFilePanel() {
    focusIds.current = [ADD_FILES_ID];
    setSuggestions(null);
    setAddingFile(false);
  }

  function addSuggestions(choices) {
    const dated = suggestions.dates.filter((d, i) => d.kind !== 'new' && choices.dates[i].use);
    // A day typed earlier would otherwise still show over the one from the file.
    setPendingDates((prev) => ({ ...prev, ...Object.fromEntries(dated.map((d) => [d.key, null])) }));
    edit((d) => applySuggestions(d, suggestions, choices));
    closeFilePanel();
  }

  function goBack() {
    focusIds.current = [SAVE_ID];
    setConfirming(false);
  }

  return (
    <div className="screen course-editor">
      {firstReview && <WizardSteps current={2} />}
      <div className="editor-head">
        <h1>{firstReview ? 'Review your course' : 'Edit course'}</h1>
        <button
          type="button"
          id={ADD_FILES_ID}
          className="btn-secondary"
          disabled={busy || confirming || addingFile}
          onClick={() => setAddingFile(true)}
        >
          Add files
        </button>
      </div>
      <p className="subtitle">
        {firstReview
          ? 'Check what was found in your syllabus, and correct anything that is wrong.'
          : 'Nothing changes until you save.'}
      </p>

      <div ref={filePanelRef}>
        {addingFile && !suggestions && (
          <AddFile
            courseId={course.courseId}
            draft={draft}
            disabled={busy || confirming}
            onReading={setReading}
            onChosen={setFileWaiting}
            onSuggestions={showSuggestions}
            onClose={closeFilePanel}
          />
        )}
        {suggestions && (
          <FileSuggestions
            suggestions={suggestions}
            draft={draft}
            today={today}
            onAdd={addSuggestions}
            onDiscard={closeFilePanel}
          />
        )}
      </div>

      <fieldset className="course-editor__fields" disabled={busy || confirming || locked}>
        <label>
          Course name
          <input
            type="text"
            value={draft.name}
            onChange={(e) => edit((d) => renameCourse(d, e.target.value))}
          />
        </label>
        <FileList files={course.files} newFiles={draft.newFiles} today={today} />
        {firstReview && (
          <PhotoNotice fromImages={openedCourse.fromImages} unreadable={openedCourse.unreadableImages} />
        )}
        {firstReview && <EmptyModulesNotice modules={draft.modules} />}

        <EditorDates
          draft={draft}
          modules={keptModules}
          storedDates={storedDates}
          today={today}
          pendingDates={pendingDates}
          onPendingDate={changePendingDate}
          edit={edit}
        />

        {draft.modules.map((module, i) => (
          <EditorModule
            key={module.key}
            module={module}
            number={keptModules.find((m) => m.key === module.key)?.number}
            isFirst={i === 0}
            isLast={i === draft.modules.length - 1}
            otherModules={keptModules.filter((m) => m.key !== module.key)}
            hasUpcomingDate={hasUpcomingDate(draft, module.key, today)}
            nextKey={draft.nextKey}
            edit={edit}
          />
        ))}
        <button
          type="button"
          className="btn-secondary"
          onClick={() => edit((d) => addModule(d, ''), [`new-${draft.nextKey}-name`])}
        >
          + Add a module
        </button>
      </fieldset>

      {(error || result) && (
        <div id={MESSAGE_ID} className="editor-message" tabIndex={-1}>
          {error && <p className="error" role="alert">{error.message}</p>}
          {error?.conflict && (
            <button type="button" className="btn-secondary" disabled={busy || locked} onClick={loadLatest}>
              Load the latest version
            </button>
          )}
          {result && <p className="success" role="status">{result.text}</p>}
          {result?.plan === 'needs_setup' && (
            <button type="button" className="btn-secondary" onClick={onSetup}>
              Finish setup
            </button>
          )}
          {result && <PlanWarning warnings={result.warnings} />}
        </div>
      )}

      {confirming ? (
        <ConfirmPanel
          title="Save these changes?"
          confirmLabel="Delete them and save"
          cancelLabel="Go back"
          danger
          onConfirm={save}
          onCancel={goBack}
        >
          <RemovalSummary {...removed} />
        </ConfirmPanel>
      ) : (
        <div className="editor-footer">
          <div id="editor-blockers" className="editor-blockers" role="status">
            {blockers.map((text, i) => <p key={i}>{text}</p>)}
          </div>
          <div className="data-panel__actions">
            <button type="button" className="btn-secondary" disabled={busy} onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              id={SAVE_ID}
              className="btn-primary"
              disabled={busy || blockers.length > 0}
              aria-describedby="editor-blockers"
              onClick={handleSave}
            >
              {busy && 'Saving…'}
              {!busy && (firstReview ? 'Save and continue' : 'Save and update plan')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
