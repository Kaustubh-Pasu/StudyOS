// One document to read: a PDF, a set of photos, or pasted text. Switching between them
// keeps all three, but only the one in `mode` is checked and sent.
//
// A photo is { id, name, jpeg }, where `jpeg` is null until it has been converted.
export const NO_DOCUMENT = Object.freeze({ mode: 'pdf', file: null, photos: [], text: '' });

export function documentProblem({ mode, file, photos, text }) {
  if (mode === 'pdf') return file ? null : 'Choose a PDF.';
  if (mode === 'photos') {
    if (photos.length === 0) return 'Choose a photo.';
    return photos.every((photo) => photo.jpeg) ? null : 'Wait until your photos are ready.';
  }
  return text.trim() ? null : 'Paste some text.';
}

// Adds the document to a form, under the names both upload routes expect. A photo keeps the
// name the student knows, also when it was converted from another format.
export function addDocument(formData, { mode, file, photos, text }) {
  if (mode === 'pdf') formData.append('syllabus', file);
  else if (mode === 'photos') photos.forEach(({ name, jpeg }) => formData.append('images', jpeg, name));
  else formData.append('syllabusText', text);
}

// Whether anything was chosen at all, also in the kinds that aren't shown.
export function hasDocument({ file, photos, text }) {
  return file !== null || photos.length > 0 || text.trim() !== '';
}

// What is being read, as in "Reading 3 photos…".
export function describeDocument({ mode, file, photos }) {
  if (mode === 'pdf') return file.name;
  if (mode === 'photos') return photos.length === 1 ? photos[0].name : `${photos.length} photos`;
  return 'the pasted text';
}

export function movePhoto(photos, index, step) {
  const moved = [...photos];
  moved.splice(index + step, 0, ...moved.splice(index, 1));
  return moved;
}
