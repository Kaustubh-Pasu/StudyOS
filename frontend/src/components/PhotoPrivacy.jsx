import { useEffect, useState } from 'react';
import { requestJSON } from '../lib/api';

// Says where photos will go. A server the student chose is named by its address, because
// even Ollama can run on another computer.
export default function PhotoPrivacy() {
  const [provider, setProvider] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    requestJSON('/settings', { signal: controller.signal }, '')
      .then((data) => setProvider(data.providers.find((p) => p.id === data.provider)))
      .catch(() => {}); // the general sentence is still true
    return () => controller.abort();
  }, []);

  let reader = 'your AI provider';
  if (provider) reader = (provider.urlEditable && provider.baseUrl) || provider.label;
  return (
    <p className="editor-note">
      Photos are sent to {reader} to be read. StudyOS keeps only their names.
    </p>
  );
}
