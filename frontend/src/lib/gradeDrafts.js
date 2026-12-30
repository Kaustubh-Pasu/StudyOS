import { sendJSON } from './api';
import { toDraft, validateDraft } from './grades';

// A draft can outlive its card when the student leaves Progress.
const pendingDrafts = new Map();

export function draftFor(course) {
  return pendingDrafts.get(course.courseId)?.draft ?? toDraft(course);
}

// Also true while a save is on its way.
export function hasPendingDraft(courseId) {
  return pendingDrafts.has(courseId);
}

export function discardDraft(courseId) {
  pendingDrafts.delete(courseId);
}

export function forgetGradeDrafts() {
  pendingDrafts.clear();
}

export async function saveDraft(courseId, draft) {
  // Each attempt takes the place of the last one, even if the new draft is incomplete.
  const attempt = { draft };
  pendingDrafts.set(courseId, attempt);
  const checked = validateDraft(draft);
  if (checked.error) return { error: checked.error };
  try {
    const updated = await sendJSON(
      `/grades/${encodeURIComponent(courseId)}`,
      'PUT',
      checked.value,
      'Failed to save grades.'
    );
    if (pendingDrafts.get(courseId) !== attempt) return {};
    pendingDrafts.delete(courseId);
    return { updated };
  } catch (err) {
    return pendingDrafts.get(courseId) === attempt ? { error: err.message } : {};
  }
}
