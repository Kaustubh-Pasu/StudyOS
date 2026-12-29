// Reads "essay draft fri 5pm #bio" as a to-do.
export function parseQuickAdd(text) {
  return { title: text.trim(), dueOn: null, dueTime: null, courseId: null };
}
