export default function Nav({ setupDone, onRevisit }) {
  return (
    <header className="nav">
      <div className="nav-inner">
        <span className="nav-brand">StudyOS</span>
        {setupDone && (
          <button className="nav-link" onClick={onRevisit}>
            Revisit Setup
          </button>
        )}
      </div>
    </header>
  );
}
