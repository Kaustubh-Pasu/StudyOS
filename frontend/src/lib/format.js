// Small text helpers shared by several screens.

export function pluralize(count, noun) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

// Returns null when there is no readable date, so callers can leave it out.
export function formatDate(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

// Rounds kilobytes up, so a small file never reads as "0 KB".
export function formatBytes(bytes) {
  const kilobytes = bytes / 1024;
  if (kilobytes < 1024) return `${Math.ceil(kilobytes)} KB`;
  return `${(kilobytes / 1024).toFixed(1)} MB`;
}

// "Arrays", "Arrays and Trees", "Arrays, Trees and Graphs".
export function joinNames(names) {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

// Whether two names are the same apart from capitals and spaces.
export function isSameName(a, b) {
  const plain = (name) => name.trim().replace(/\s+/g, ' ').toLowerCase();
  return plain(a) === plain(b);
}

// 45 → "45 min", 60 → "1 h", 150 → "2 h 30 min"
export function formatMinutes(minutes) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours > 0 && `${hours} h`, (rest > 0 || hours === 0) && `${rest} min`].filter(Boolean).join(' ');
}

// The files of one document: their names, or a count when a list would be too long to read.
export function describeFiles(names) {
  return names.length > 2 ? `${names.length} photos` : joinNames(names);
}

export function formatTime(dueTime) {
  const [hours, minutes] = dueTime.split(':').map(Number);
  const suffix = hours >= 12 ? 'pm' : 'am';
  const hour = hours % 12 || 12;
  return minutes ? `${hour}:${String(minutes).padStart(2, '0')} ${suffix}` : `${hour} ${suffix}`;
}
