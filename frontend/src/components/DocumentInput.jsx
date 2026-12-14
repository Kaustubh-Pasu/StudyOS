const MODES = [
  { value: 'pdf', label: 'Upload PDF' },
  { value: 'text', label: 'Paste text' },
];

// Chooses one document: a PDF or pasted text. `document` is from lib/documents.js. Both
// fields stay on the page, so switching between them keeps the chosen file.
export default function DocumentInput({ document, onChange, textPlaceholder, disabled = false }) {
  const { mode, text } = document;
  const change = (changes) => onChange({ ...document, ...changes });

  return (
    <div className="document-input">
      <div className="toggle" role="group" aria-label="Kind of document">
        {MODES.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            className={mode === value ? 'active' : ''}
            aria-pressed={mode === value}
            disabled={disabled}
            onClick={() => change({ mode: value })}
          >
            {label}
          </button>
        ))}
      </div>
      <div hidden={mode !== 'pdf'}>
        <label>
          PDF file
          <input
            type="file"
            accept=".pdf"
            disabled={disabled}
            onChange={(e) => change({ file: e.target.files[0] ?? null })}
          />
        </label>
      </div>
      <div hidden={mode !== 'text'}>
        <label>
          Text
          <textarea
            value={text}
            placeholder={textPlaceholder}
            disabled={disabled}
            onChange={(e) => change({ text: e.target.value })}
          />
        </label>
      </div>
    </div>
  );
}
