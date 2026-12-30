import { useState, useEffect, useRef } from 'react';
import ImportPanel from './ImportPanel';
import DeleteDataPanel from './DeleteDataPanel';
import { requestJSON, sendJSON } from '../lib/api';
import { downloadExport } from '../lib/exportData';
import { formatBytes, pluralize } from '../lib/format';
import { forgetGradeDrafts } from '../lib/gradeDrafts';
import { localToday } from '../lib/today';

const MAX_IMPORT_BYTES = 10 * 1024 * 1024; // the server's limit

const FILE_CONTENTS = {
  'studyos.db': 'courses, plan, notes, recall, to-dos, grades',
  'settings.json': 'AI provider and API keys',
};
const OLD_FILE = 'left by an older version';

async function readExportFile(file) {
  if (file.size > MAX_IMPORT_BYTES) throw new Error('This file is too big. The limit is 10 MB.');
  const text = await file.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("This isn't a StudyOS export.");
  }
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    throw new Error("Your browser didn't allow copying. Select the path and copy it yourself.");
  }
}

function importMessage(mode, courseCount) {
  const courses = pluralize(courseCount, 'course');
  return mode === 'add' ? `Added ${courses}.` : `Your data now matches the file: ${courses}.`;
}

function StorageSummary({ storage, busy, onCopy }) {
  const { counts, files, folder, inDocker } = storage;
  return (
    <div className="data-summary">
      <p>
        {`Stored on this computer: ${pluralize(counts.courses, 'course')}, ${pluralize(counts.concepts, 'topic')}, ${counts.finished} finished`}
      </p>
      <ul className="data-files">
        {files.map(({ name, bytes }) => (
          <li key={name}>
            <code>{name}</code>
            <span className="data-files__contents">{FILE_CONTENTS[name] ?? OLD_FILE}</span>
            <span className="data-files__size">{formatBytes(bytes)}</span>
          </li>
        ))}
      </ul>
      {inDocker ? (
        <p>
          StudyOS is running in Docker, so these files are in its <code>backend_data</code> volume.
          You can&apos;t open them in Finder or File Explorer; use Export to get a copy. Running{' '}
          <code>docker compose down -v</code> deletes them.
        </p>
      ) : (
        <div className="data-folder">
          <p>
            Folder: <code>{folder}</code>
          </p>
          <button
            type="button"
            className="btn-secondary"
            aria-label="Copy folder path"
            disabled={busy}
            onClick={onCopy}
          >
            Copy
          </button>
        </div>
      )}
    </div>
  );
}

function ActionRow({ title, description, children }) {
  return (
    <div className="settings-row data-row">
      <div className="settings-row-text">
        <h3 className="data-row__title">{title}</h3>
        <p className="settings-row-desc">{description}</p>
      </div>
      {children}
    </div>
  );
}

// onChanged: stored data changed. onDeleted: all of it is gone.
// onSetup: the student wants to choose study days and hours.
export default function DataSettings({
  onChanged = () => {},
  onDeleted = () => {},
  onSetup = () => {},
}) {
  const [storage, setStorage] = useState(null); // null until loaded
  const [panel, setPanel] = useState(null); // { type: 'import', … } | { type: 'delete' } | null
  const [busy, setBusy] = useState(null); // the running action, or null
  const [error, setError] = useState(null);
  const [status, setStatus] = useState('');
  const [needsSetup, setNeedsSetup] = useState(false);
  const fileInputRef = useRef(null);
  const importButtonRef = useRef(null);
  const deleteButtonRef = useRef(null);
  const focusTargetRef = useRef(null);
  const filesPickedRef = useRef(0);

  // Never hides an error that is already on screen.
  function loadStorage() {
    return requestJSON('/data', undefined, "Failed to load what's stored.")
      .then(setStorage)
      .catch((err) => setError((current) => current ?? err.message));
  }

  useEffect(() => {
    loadStorage();
  }, []);

  // Closing a panel, or disabling a button while it works, drops keyboard focus.
  // Put it back once the screen has settled, unless the student has moved on.
  useEffect(() => {
    if (busy || !focusTargetRef.current) return;
    if (document.activeElement === document.body) focusTargetRef.current.focus();
    focusTargetRef.current = null;
  }, [busy, panel]);

  function clearMessages() {
    setError(null);
    setStatus('');
    setNeedsSetup(false);
  }

  // Runs one action at a time and shows its error. Resolves to whether it worked.
  async function run(action, work) {
    focusTargetRef.current = document.activeElement;
    clearMessages();
    setBusy(action);
    try {
      await work();
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(null);
    }
  }

  function closePanel(buttonRef) {
    focusTargetRef.current = buttonRef.current;
    setPanel(null);
  }

  function handleCopy() {
    run('copy', async () => {
      await copyText(storage.folder);
      setStatus('Folder path copied.');
    });
  }

  function handleExport() {
    run('export', async () => {
      await downloadExport();
      setStatus('Export saved to your downloads.');
    });
  }

  function handleFileChange(e) {
    const file = e.target.files[0];
    if (!file) return;
    setPanel(null);
    run('check', async () => {
      focusTargetRef.current = importButtonRef.current;
      const contents = await readExportFile(file);
      const summary = await sendJSON(
        '/data/import/preview',
        'POST',
        { file: contents },
        'Failed to check this file.'
      );
      filesPickedRef.current += 1;
      setPanel({
        type: 'import',
        id: filesPickedRef.current,
        fileName: file.name,
        file: contents,
        summary,
      });
    });
    e.target.value = ''; // so choosing the same file again counts as a change
  }

  function handleImport(choices) {
    run('import', async () => {
      const body = { ...choices, file: panel.file, today: localToday() };
      const result = await sendJSON('/data/import', 'POST', body, 'Failed to import this file.');
      if (choices.mode === 'replace') forgetGradeDrafts();
      setStatus(importMessage(choices.mode, result.courseCount));
      setNeedsSetup(!result.planned);
      closePanel(importButtonRef);
      onChanged();
      loadStorage();
    });
  }

  function handleDeleteToggle() {
    clearMessages();
    setPanel((current) => (current?.type === 'delete' ? null : { type: 'delete' }));
  }

  async function handleDelete() {
    const deleted = await run('delete', () =>
      requestJSON('/data', { method: 'DELETE' }, 'Failed to delete your data.')
    );
    if (deleted) {
      onDeleted();
      return;
    }
    // The courses can already be gone when only a file couldn't be removed.
    onChanged();
    loadStorage();
  }

  function handleRetry() {
    setError(null);
    loadStorage();
  }

  const isBusy = busy !== null;

  return (
    <section className="card settings-card" aria-labelledby="data-title">
      <h2 id="data-title" className="settings-row-title">
        Your data
      </h2>

      {storage && (
        <>
          <StorageSummary storage={storage} busy={isBusy} onCopy={handleCopy} />

          <ActionRow
            title="Export"
            description="Save a copy of everything: courses, plan, study time, notes, guides, recall cards, to-dos and grades. The names of your course files are included, but not the files. API keys are not included."
          >
            <button type="button" className="btn-secondary" disabled={isBusy} onClick={handleExport}>
              {busy === 'export' ? 'Exporting…' : 'Export'}
            </button>
          </ActionRow>

          <ActionRow title="Import" description="Restore a copy, or add courses from one. A course brings its notes, guides, recall cards, to-dos and grades.">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              aria-label="Export file to import"
              hidden
              onChange={handleFileChange}
            />
            <button
              ref={importButtonRef}
              type="button"
              className="btn-secondary"
              disabled={isBusy}
              onClick={() => fileInputRef.current.click()}
            >
              {busy === 'check' ? 'Checking…' : 'Choose file'}
            </button>
          </ActionRow>
          {panel?.type === 'import' && (
            <ImportPanel
              key={panel.id}
              fileName={panel.fileName}
              summary={panel.summary}
              currentCourseCount={storage.counts.courses}
              busy={isBusy}
              onImport={handleImport}
              onCancel={() => {
                clearMessages();
                closePanel(importButtonRef);
              }}
              onExport={handleExport}
            />
          )}

          <ActionRow title="Delete" description="Remove everything StudyOS has stored.">
            <button
              ref={deleteButtonRef}
              type="button"
              className="btn-delete"
              aria-expanded={panel?.type === 'delete'}
              aria-controls={panel?.type === 'delete' ? 'delete-panel' : undefined}
              disabled={isBusy}
              onClick={handleDeleteToggle}
            >
              Delete everything
            </button>
          </ActionRow>
          {panel?.type === 'delete' && (
            <DeleteDataPanel
              busy={isBusy}
              environmentKeys={storage.environmentKeys}
              onDelete={handleDelete}
              onCancel={() => {
                clearMessages();
                closePanel(deleteButtonRef);
              }}
              onExport={handleExport}
            />
          )}
        </>
      )}

      <div className="data-messages">
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <p className="success" role="status">
          {status}
        </p>
        {needsSetup && (
          <>
            <p className="settings-row-desc">
              Some work isn&apos;t in your plan yet. Set your study days and hours to plan it.
            </p>
            <button type="button" className="btn-primary" onClick={onSetup}>
              Finish setup
            </button>
          </>
        )}
        {!storage && error && (
          <button type="button" className="btn-secondary" onClick={handleRetry}>
            Try again
          </button>
        )}
      </div>
    </section>
  );
}
