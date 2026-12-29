import { useState, useEffect, useMemo, useRef } from 'react';
import CommandPalette from './components/CommandPalette';
import CourseCreation from './components/CourseCreation';
import CourseEditor from './components/CourseEditor';
import ConfirmPanel from './components/ConfirmPanel';
import FocusBar from './components/FocusBar';
import ProgressView from './components/ProgressView';
import RecallView from './components/RecallView';
import SetupChat from './components/SetupChat';
import ScheduleView from './components/ScheduleView';
import CoursesView from './components/CoursesView';
import Settings from './components/Settings';
import Dashboard from './components/Dashboard';
import Sidebar from './components/Sidebar';
import TopicView from './components/TopicView';
import { useTheme } from './lib/theme';
import { API_BASE, requestJSON } from './lib/api';
import { openPalette } from './lib/commands';
import { CourseOrderProvider } from './lib/courseColor';
import { forgetGradeDrafts } from './components/GradeCard';
import { FocusProvider, forgetFocus } from './lib/focusTimer';
import { localToday, useToday } from './lib/today';
import { forgetDrafts } from './lib/topic';
import { announcePlanChange } from './lib/useSchedule';

const VIEWS = Object.freeze({
  DASHBOARD: 'dashboard',
  CREATE: 'create',
  REVIEW: 'review',
  CHAT: 'chat',
  SCHEDULE: 'schedule',
  COURSES: 'courses',
  RECALL: 'recall',
  PROGRESS: 'progress',
  TOPIC: 'topic',
  SETTINGS: 'settings',
});

// Everything else works without an AI provider, so only these ask for one.
const NEEDS_AI = [VIEWS.CREATE, VIEWS.REVIEW, VIEWS.CHAT];

// The course editor closes when it is left, so a topic opened from it leads back to the list.
const BACK_TO = { [VIEWS.REVIEW]: VIEWS.COURSES };

export default function App() {
  // A new object for every visit to a screen. `view` is null while the first is decided.
  const [visit, setVisit] = useState({ view: null });
  const { view } = visit;
  const [courseData, setCourseData] = useState(null);
  const [setupDone, setSetupDone] = useState(null); // null until known
  const [revisiting, setRevisiting] = useState(false);
  const [aiReady, setAiReady] = useState(true);
  const [courses, setCourses] = useState(null); // for the sidebar; null until known
  const [dataVersion, setDataVersion] = useState(0); // bumped when the courses changed on the same screen
  const [unsaved, setUnsaved] = useState(false); // the course editor has unsaved changes
  const [leaving, setLeaving] = useState(null); // { action, focused } waiting for an answer about them
  const mainRef = useRef(null);
  const visitRef = useRef(visit); // the current visit, for requests that finish later
  visitRef.current = visit;
  const today = useToday(); // the screens about today start over at midnight
  const { theme, cycle, setTheme } = useTheme();
  const courseOrder = useMemo(() => (courses ?? []).map((course) => course.id), [courses]);

  function setView(next) {
    setVisit((current) => (current.view === next ? current : { view: next }));
  }

  // Re-checks whether saved preferences (setup) exist and an AI provider is
  // ready, syncing the flags that gate the sidebar's setup link and the
  // AI provider banner. Reused after data was imported or deleted, so it must be able to turn
  // them off again too.
  function refresh(signal) {
    fetch(`${API_BASE}/preferences`, { signal })
      .then((res) => setSetupDone(res.ok))
      .catch((err) => {
        if (err.name !== 'AbortError') console.error('Failed to load preferences:', err);
      });
    fetch(`${API_BASE}/settings`, { signal })
      .then((res) => {
        if (!res.ok) throw new Error('Failed to load settings.');
        return res.json();
      })
      .then((data) => setAiReady(Boolean(data.ready)))
      .catch((err) => {
        if (err.name !== 'AbortError') console.error('Failed to load settings:', err);
      });
  }

  useEffect(() => {
    const controller = new AbortController();
    refresh(controller.signal);

    // Decide where to land on first load: the dashboard if a schedule exists,
    // else the course list if any course exists, else the create flow.
    const land = (next) => setVisit((current) => (current.view === null ? { view: next } : current));
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/schedule`, { signal: controller.signal });
        if (res.ok) {
          land(VIEWS.DASHBOARD);
          return;
        }
        const cRes = await fetch(`${API_BASE}/courses?today=${localToday()}`, { signal: controller.signal });
        const list = cRes.ok ? await cRes.json() : [];
        land(Array.isArray(list) && list.length > 0 ? VIEWS.COURSES : VIEWS.CREATE);
      } catch (err) {
        if (err.name !== 'AbortError') land(VIEWS.CREATE);
      }
    })();

    return () => controller.abort();
  }, []);

  // Loaded again for every screen, so the sidebar shows courses added or deleted since.
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_BASE}/courses?today=${localToday()}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => setCourses(Array.isArray(data) ? data : []))
      .catch(() => {});
    return () => controller.abort();
  }, [view, dataVersion]);

  // The browser asks before closing or reloading the tab.
  useEffect(() => {
    if (!unsaved) return undefined;
    const askFirst = (e) => e.preventDefault();
    window.addEventListener('beforeunload', askFirst);
    return () => window.removeEventListener('beforeunload', askFirst);
  }, [unsaved]);

  function reloadSidebar() {
    setDataVersion((version) => version + 1);
  }

  // `from` is where the topic's back button leads.
  function openTopic(topicId) {
    leave(() => setVisit(({ view: left, from }) => (
      { view: VIEWS.TOPIC, topicId, from: left === VIEWS.TOPIC ? from : BACK_TO[left] ?? left }
    )));
  }

  // Every change of screen the student starts goes through here, so that the course
  // editor can ask about unsaved changes first.
  function leave(action) {
    if (unsaved) setLeaving({ action, focused: document.activeElement });
    else finishLeaving(action);
  }

  function finishLeaving(action) {
    if (view === VIEWS.REVIEW) setCourseData(null); // later screens aren't about this course
    setLeaving(null);
    action();
  }

  function keepEditing() {
    leaving.focused?.focus();
    setLeaving(null);
  }

  // Handlers passed to a screen belong to the visit they were rendered in. A request can
  // finish after the student left, even if they came back to the same screen since. Its
  // result is stored by then, so only the sidebar changes and they stay where they are.
  function continueVisit(action) {
    if (visitRef.current === visit) action();
    else reloadSidebar();
  }

  function handleUploadSuccess(data) {
    continueVisit(() => {
      setCourseData(data);
      setView(VIEWS.REVIEW);
    });
  }

  // Rejects when the course can't be loaded; the course card shows why.
  async function handleEditCourse(courseId) {
    const path = `/courses/${encodeURIComponent(courseId)}`;
    const course = await requestJSON(path, undefined, 'Failed to load this course.');
    continueVisit(() => {
      setCourseData(course);
      setView(VIEWS.REVIEW);
    });
  }

  function handleCourseSaved(course, { firstReview }) {
    reloadSidebar();
    if (visitRef.current !== visit) return;
    setLeaving(null);
    if (!firstReview) return;
    setCourseData(course);
    setRevisiting(false);
    setView(VIEWS.CHAT);
  }

  function handleSetupComplete() {
    setSetupDone(true);
    continueVisit(() => {
      setRevisiting(false);
      setCourseData(null);
      setView(VIEWS.DASHBOARD);
    });
  }

  // Opens the setup chat outside the wizard, to change saved study hours or to set
  // them for the first time. courseData can be null here; SetupChat handles both.
  function handleSetup() {
    leave(() => {
      setRevisiting(Boolean(setupDone));
      setView(VIEWS.CHAT);
    });
  }

  // Sidebar destinations map 1:1 to top-level views.
  function handleNavigate(target) {
    leave(() => {
      setRevisiting(false);
      setView(target);
    });
  }

  function handleAddCourse() {
    leave(() => setView(VIEWS.CREATE));
  }

  function handleSettingsSaved() {
    setAiReady(true);
  }

  // Settings imported data, or a delete stopped partway: what was loaded before
  // can be out of date.
  function handleDataChanged() {
    // An open course may hold unsaved edits, and its save checks for changes itself.
    if (visitRef.current.view !== VIEWS.REVIEW) setCourseData(null);
    reloadSidebar();
    refresh();
  }

  function handleSampleLoaded() {
    handleDataChanged();
    setView(VIEWS.DASHBOARD);
  }

  // Courses were deleted on their own screen.
  function handleCoursesChanged() {
    reloadSidebar();
    refresh();
  }

  // Back to a first run. The button that had keyboard focus is gone, so focus
  // moves to the new screen.
  function handleDataDeleted() {
    forgetDrafts();
    forgetFocus();
    forgetGradeDrafts();
    handleDataChanged();
    setCourseData(null);
    setLeaving(null);
    setTheme('system');
    setView(VIEWS.CREATE);
    mainRef.current.focus();
  }

  return (
    <CourseOrderProvider value={courseOrder}>
      <FocusProvider>
        <div className="app-shell">
          <Sidebar
            view={view}
            courses={courses ?? []}
            setupDone={setupDone}
            onSearch={openPalette}
            onNavigate={handleNavigate}
            onAddCourse={handleAddCourse}
            onSetup={handleSetup}
            theme={theme}
            onCycleTheme={cycle}
          />
          <main className="app-main" ref={mainRef} tabIndex={-1}>
            {!aiReady && NEEDS_AI.includes(view) && (
              <div className="settings-banner">
                <p>Choose an AI provider in Settings to enable syllabus parsing and chat.</p>
                <button className="btn-primary" onClick={() => leave(() => setView(VIEWS.SETTINGS))}>
                  Open Settings
                </button>
              </div>
            )}
            <div className="app-container">
              {view === null && (
                <div className="skeleton-stack" aria-hidden="true">
                  <div className="skeleton" style={{ height: '14rem' }} />
                  <div className="skeleton" style={{ height: '4rem' }} />
                </div>
              )}
              {view === VIEWS.DASHBOARD && (
                <Dashboard
                  key={today}
                  onAddCourse={handleAddCourse}
                  needsSetup={setupDone === false}
                  onSetup={handleSetup}
                  onOpenTopic={openTopic}
                  onOpenRecall={() => handleNavigate(VIEWS.RECALL)}
                />
              )}
              {view === VIEWS.CREATE && (
                <CourseCreation
                  onSuccess={handleUploadSuccess}
                  onSampleLoaded={courses?.length === 0 ? handleSampleLoaded : undefined}
                />
              )}
              {view === VIEWS.REVIEW && courseData && (
                <>
                  {leaving && (
                    <ConfirmPanel
                      title="You have unsaved changes."
                      confirmLabel="Discard changes"
                      cancelLabel="Keep editing"
                      danger
                      onConfirm={() => finishLeaving(leaving.action)}
                      onCancel={keepEditing}
                    />
                  )}
                  <CourseEditor
                    course={courseData}
                    onSaved={handleCourseSaved}
                    onClose={() => handleNavigate(VIEWS.COURSES)}
                    onDirtyChange={setUnsaved}
                    onSetup={handleSetup}
                  />
                </>
              )}
              {view === VIEWS.CHAT && (
                <SetupChat
                  courseData={courseData}
                  courses={courses ?? []}
                  revisiting={revisiting}
                  onComplete={handleSetupComplete}
                />
              )}
              {view === VIEWS.SCHEDULE && (
                <ScheduleView key={today} onAddCourse={handleAddCourse} onOpenTopic={openTopic} />
              )}
              {view === VIEWS.COURSES && (
                <CoursesView
                  onAddCourse={handleAddCourse}
                  onChanged={handleCoursesChanged}
                  onEdit={handleEditCourse}
                />
              )}
              {view === VIEWS.RECALL && <RecallView onOpenTopic={openTopic} />}
              {view === VIEWS.PROGRESS && <ProgressView key={today} onOpenTopic={openTopic} />}
              {view === VIEWS.TOPIC && (
                <TopicView
                  key={visit.topicId}
                  topicId={visit.topicId}
                  onOpenTopic={openTopic}
                  onBack={() => handleNavigate(visit.from ?? VIEWS.DASHBOARD)}
                />
              )}
              {view === VIEWS.SETTINGS && (
                <Settings
                  onSaved={handleSettingsSaved}
                  onDataChanged={handleDataChanged}
                  onDataDeleted={handleDataDeleted}
                  onSetup={handleSetup}
                  setupDone={Boolean(setupDone)}
                  theme={theme}
                  setTheme={setTheme}
                />
              )}
            </div>
          </main>
          <FocusBar visit={visit} onOpenTopic={openTopic} onFinished={announcePlanChange} />
          <CommandPalette onNavigate={handleNavigate} onOpenTopic={openTopic} onAddCourse={handleAddCourse} />
        </div>
      </FocusProvider>
    </CourseOrderProvider>
  );
}
