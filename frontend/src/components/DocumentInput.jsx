import { useRef, useState } from 'react';
import { MAX_PHOTOS, PHOTO_TYPES, toJpeg } from '../lib/images';
import Icon from './Icon';
import PhotoList from './PhotoList';
import PhotoPrivacy from './PhotoPrivacy';

const MODES = [
  { value: 'pdf', label: 'Upload PDF', icon: 'file' },
  { value: 'photos', label: 'Add photos', icon: 'photo' },
  { value: 'text', label: 'Paste text', icon: 'text' },
];

const TOO_MANY = `You can add up to ${MAX_PHOTOS} photos at a time. The rest were left out.`;

const isPdf = (file) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

// A place to drop files that is also the button to choose them.
function DropZone({ label, title, hint, icon, accept, multiple = false, disabled, onFiles }) {
  const [over, setOver] = useState(false);

  function handleDrop(e) {
    e.preventDefault();
    setOver(false);
    if (!disabled && e.dataTransfer.files.length > 0) onFiles([...e.dataTransfer.files]);
  }

  return (
    <label
      className={`dropzone${over ? ' dropzone--over' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setOver(!disabled); }}
      onDragLeave={() => setOver(false)}
      onDrop={handleDrop}
    >
      <span className="dropzone__icon"><Icon name={icon} /></span>
      <span className="dropzone__title">{title}</span>
      <span className="dropzone__hint">{hint}</span>
      <input
        type="file"
        className="sr-only"
        aria-label={label}
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        onChange={(e) => {
          const files = [...e.target.files];
          if (files.length > 0) onFiles(files);
          if (multiple) e.target.value = ''; // so the same photo can be chosen again
        }}
      />
    </label>
  );
}

// Chooses one document: a PDF, photos or pasted text. `document` is from lib/documents.js,
// and `onChange` gets a function of the current one, because photos are converted meanwhile.
export default function DocumentInput({ document, onChange, textPlaceholder, disabled = false }) {
  const { mode, file, photos, text } = document;
  const [problems, setProblems] = useState([]); // about the photos chosen last
  const nextId = useRef(1);
  const change = (changes) => onChange((current) => ({ ...current, ...changes }));
  const changePhotos = (update) =>
    onChange((current) => ({ ...current, photos: update(current.photos) }));

  // One at a time: a phone could run out of memory on several large photos at once.
  async function addPhotos(files) {
    const room = MAX_PHOTOS - photos.length;
    const added = files.slice(0, room).map((source) => {
      const id = nextId.current;
      nextId.current += 1;
      return { id, name: source.name, jpeg: null, source };
    });
    setProblems(files.length > room ? [TOO_MANY] : []);
    onChange((current) => ({
      ...current,
      mode: 'photos',
      photos: [...current.photos, ...added.map(({ id, name, jpeg }) => ({ id, name, jpeg }))],
    }));

    for (const { id, source } of added) {
      try {
        const jpeg = await toJpeg(source);
        changePhotos((list) => list.map((photo) => (photo.id === id ? { ...photo, jpeg } : photo)));
      } catch (err) {
        changePhotos((list) => list.filter((photo) => photo.id !== id));
        setProblems((list) => [...list, err.message]);
      }
    }
  }

  // Dropped files can be of the other kind.
  function handleFiles(files) {
    const pdf = files.find(isPdf);
    if (pdf) change({ mode: 'pdf', file: pdf });
    else if (mode === 'pdf' && !files[0].type.startsWith('image/')) change({ file: files[0] });
    else addPhotos(files);
  }

  return (
    <div className="document-input">
      <div className="toggle toggle--wide" role="group" aria-label="Kind of document">
        {MODES.map(({ value, label, icon }) => (
          <button
            key={value}
            type="button"
            className={mode === value ? 'active' : ''}
            aria-pressed={mode === value}
            disabled={disabled}
            onClick={() => change({ mode: value })}
          >
            <Icon name={icon} />
            {label}
          </button>
        ))}
      </div>

      <div hidden={mode !== 'pdf'}>
        <DropZone
          label="PDF file"
          icon="file"
          title={file ? file.name : 'Choose a PDF, or drop it here'}
          hint={file ? 'Choose another to replace it' : 'Up to 20 MB'}
          accept=".pdf"
          disabled={disabled}
          onFiles={handleFiles}
        />
      </div>

      <div hidden={mode !== 'photos'} className="document-input__photos">
        <PhotoList photos={photos} disabled={disabled} onChange={changePhotos} />
        {photos.length < MAX_PHOTOS && (
          <DropZone
            label="Photos"
            icon="photo"
            title={photos.length > 0 ? 'Add more photos' : 'Choose photos or screenshots, or drop them here'}
            hint={`JPEG, PNG, WebP or iPhone photos (HEIC). Up to ${MAX_PHOTOS}, read together in order`}
            accept={PHOTO_TYPES}
            multiple
            disabled={disabled}
            onFiles={handleFiles}
          />
        )}
        {problems.length > 0 && (
          <div role="alert">
            {problems.map((problem, i) => <p key={i} className="error">{problem}</p>)}
          </div>
        )}
        {mode === 'photos' && <PhotoPrivacy />}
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
