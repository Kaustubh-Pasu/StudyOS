import { requestJSON } from './api';
import { localToday } from './today';

// Fetches everything StudyOS stores and hands it to the browser as a download.
export async function downloadExport() {
  const file = await requestJSON('/data/export', undefined, 'Failed to export your data.');
  const url = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `studyos-${localToday()}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url)); // after the browser has started the download
}
