// One document to read: a PDF or pasted text. Switching between the two keeps both, but
// only the one in `mode` is checked and sent.
export const NO_DOCUMENT = Object.freeze({ mode: 'pdf', file: null, text: '' });

export function documentProblem({ mode, file, text }) {
  if (mode === 'pdf') return file ? null : 'Choose a PDF.';
  return text.trim() ? null : 'Paste some text.';
}

// Adds the document to a form, under the names both upload routes expect.
export function addDocument(formData, { mode, file, text }) {
  if (mode === 'pdf') formData.append('syllabus', file);
  else formData.append('syllabusText', text);
}

// Whether anything was chosen at all, also in the field that isn't shown.
export function hasDocument({ file, text }) {
  return file !== null || text.trim() !== '';
}
