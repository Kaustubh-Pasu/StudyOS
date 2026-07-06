import { useState, useEffect } from 'react';
import CourseCreation from './components/CourseCreation';
import ConceptReview from './components/ConceptReview';
import SupplementUpload from './components/SupplementUpload';
import SetupChat from './components/SetupChat';
import ScheduleView from './components/ScheduleView';
import CoursesView from './components/CoursesView';
import Settings from './components/Settings';
import Nav from './components/Nav';
import { API_BASE } from './lib/api';

const VIEWS = Object.freeze({
  CREATE: 'create',
  SUPPLEMENT: 'supplement',
  REVIEW: 'review',
  CHAT: 'chat',
  SCHEDULE: 'schedule',
  COURSES: 'courses',
  SETTINGS: 'settings',
});

export default function App() {
  const [view, setView] = useState(VIEWS.CREATE);
  const [courseData, setCourseData] = useState(null);
  const [setupDone, setSetupDone] = useState(false);
  const [scheduleReady, setScheduleReady] = useState(false);
  const [revisiting, setRevisiting] = useState(false);
  const [hasGeminiKey, setHasGeminiKey] = useState(true);

  // Re-checks whether preferences/schedule exist and syncs setupDone/scheduleReady.
  // Reused on mount and after course deletions, which can remove the schedule
  // (or clear it entirely once the last course is gone) server-side — so unlike
  // a mount-only check, this must be able to flip flags back to false too.
  function refresh(signal) {
    fetch(`${API_BASE}/preferences`, { signal })
      .then((res) => setSetupDone(res.ok))
      .catch((err) => {
        if (err.name !== 'AbortError') console.error('Failed to load preferences:', err);
      });
    fetch(`${API_BASE}/schedule`, { signal })
      .then((res) => setScheduleReady(res.ok))
      .catch((err) => {
        if (err.name !== 'AbortError') console.error('Failed to load schedule:', err);
      });
    fetch(`${API_BASE}/settings`, { signal })
      .then((res) => {
        if (!res.ok) throw new Error('Failed to load settings.');
        return res.json();
      })
      .then((data) => setHasGeminiKey(Boolean(data.hasGeminiKey)))
      .catch((err) => {
        if (err.name !== 'AbortError') console.error('Failed to load settings:', err);
      });
  }

  useEffect(() => {
    const controller = new AbortController();
    refresh(controller.signal);
    return () => controller.abort();
  }, []);

  function handleUploadSuccess(data) {
    setCourseData(data);
    setView(data.flaggedModules?.length > 0 ? VIEWS.SUPPLEMENT : VIEWS.REVIEW);
  }

  function handleSupplementSuccess(data) {
    setCourseData(data);
    setView(VIEWS.REVIEW);
  }

  function handleConfirm() {
    setRevisiting(false);
    setView(VIEWS.CHAT);
  }

  function handleSetupComplete() {
    setSetupDone(true);
    setScheduleReady(true);
    setRevisiting(false);
    setCourseData(null);
    setView(VIEWS.SCHEDULE);
  }

  // courseData is null when revisiting from Nav; SetupChat handles both cases.
  function handleRevisit() {
    setRevisiting(true);
    setView(VIEWS.CHAT);
  }

  function handleViewSchedule() {
    setView(VIEWS.SCHEDULE);
  }

  function handleViewCourses() {
    setView(VIEWS.COURSES);
  }

  function handleViewSettings() {
    setView(VIEWS.SETTINGS);
  }

  function handleSettingsSaved() {
    setHasGeminiKey(true);
  }

  return (
    <>
      <Nav
        setupDone={setupDone}
        scheduleReady={scheduleReady}
        onRevisit={handleRevisit}
        onViewSchedule={handleViewSchedule}
        onViewCourses={handleViewCourses}
        onViewSettings={handleViewSettings}
      />
      {!hasGeminiKey && view !== VIEWS.SETTINGS && (
        <div className="settings-banner">
          <p>Add your Gemini API key in Settings to enable syllabus parsing and chat.</p>
          <button className="btn-primary" onClick={handleViewSettings}>
            Open Settings
          </button>
        </div>
      )}
      <div className="app">
        {view === VIEWS.CREATE && <CourseCreation onSuccess={handleUploadSuccess} />}
        {view === VIEWS.SUPPLEMENT && courseData && (
          <SupplementUpload courseData={courseData} onSuccess={handleSupplementSuccess} />
        )}
        {view === VIEWS.REVIEW && courseData && (
          <ConceptReview courseData={courseData} onConfirm={handleConfirm} />
        )}
        {view === VIEWS.CHAT && (
          <SetupChat
            courseData={courseData}
            revisiting={revisiting}
            onComplete={handleSetupComplete}
          />
        )}
        {view === VIEWS.SCHEDULE && (
          <ScheduleView onAddCourse={() => setView(VIEWS.CREATE)} />
        )}
        {view === VIEWS.COURSES && (
          <CoursesView onAddCourse={() => setView(VIEWS.CREATE)} onChanged={refresh} />
        )}
        {view === VIEWS.SETTINGS && <Settings onSaved={handleSettingsSaved} />}
      </div>
    </>
  );
}
