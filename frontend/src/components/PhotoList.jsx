import { useEffect, useState } from 'react';
import { movePhoto } from '../lib/documents';
import Icon from './Icon';

function Thumbnail({ jpeg }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!jpeg) return undefined;
    const objectUrl = URL.createObjectURL(jpeg);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [jpeg]);
  return url ? <img src={url} alt="" /> : <span className="photo__loading" />;
}

// The chosen photos, in the order they will be read. `onChange` gets a function of the list.
export default function PhotoList({ photos, disabled, onChange }) {
  if (photos.length === 0) return null;
  return (
    <ol className="photo-list" aria-label="Chosen photos">
      {photos.map(({ id, name, jpeg }, i) => (
        <li key={id} className="photo" aria-busy={jpeg === null}>
          <Thumbnail jpeg={jpeg} />
          <span className="photo__name" title={name}>{jpeg ? name : 'Getting ready…'}</span>
          <span className="photo__controls">
            <button
              type="button"
              className="icon-button"
              aria-label={`Move ${name} earlier`}
              disabled={disabled || i === 0}
              onClick={() => onChange((list) => movePhoto(list, i, -1))}
            >
              <Icon name="left" />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label={`Move ${name} later`}
              disabled={disabled || i === photos.length - 1}
              onClick={() => onChange((list) => movePhoto(list, i, 1))}
            >
              <Icon name="right" />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label={`Remove ${name}`}
              disabled={disabled}
              onClick={() => onChange((list) => list.filter((photo) => photo.id !== id))}
            >
              <Icon name="close" />
            </button>
          </span>
        </li>
      ))}
    </ol>
  );
}
