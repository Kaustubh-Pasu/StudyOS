export default function Nav({
  setupDone,
  scheduleReady,
  onRevisit = () => {},
  onViewSchedule = () => {},
  onViewCourses = () => {},
  onViewSettings = () => {},
}) {
  return (
    <nav className="nav" aria-label="Primary">
      <div className="nav-inner">
        <span className="nav-brand">StudyOS</span>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button className="nav-link" onClick={onViewCourses}>
            Courses
          </button>
          {scheduleReady && (
            <button className="nav-link" onClick={onViewSchedule}>
              My Schedule
            </button>
          )}
          {setupDone && (
            <button className="nav-link" onClick={onRevisit}>
              Revisit Setup
            </button>
          )}
          <button className="nav-link" onClick={onViewSettings}>
            Settings
          </button>
        </div>
      </div>
    </nav>
  );
}
