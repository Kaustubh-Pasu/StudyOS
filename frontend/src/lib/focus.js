// Whether a panel may move keyboard focus after a request that can take minutes: only
// if focus is still in the panel, or nowhere. Otherwise the student is doing something
// else, such as answering the unsaved-changes question.
export function mayMoveFocus(panel) {
  const focused = document.activeElement;
  return !focused || focused === document.body || Boolean(panel?.contains(focused));
}
