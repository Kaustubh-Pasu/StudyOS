// Deterministic accent dot per course, hashed from its id so a course keeps the
// same color everywhere it appears (sidebar list, courses grid).
const DOT_COLORS = [
  'var(--accent)', 'var(--success)', 'var(--warning)', 'var(--info)', '#d946ef', '#0ea5e9',
];

export function courseDotColor(id) {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return DOT_COLORS[h % DOT_COLORS.length];
}
