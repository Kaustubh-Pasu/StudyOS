import { useState, useEffect } from 'react';
import CourseCreation from './components/CourseCreation';
import ConceptReview from './components/ConceptReview';
import SupplementUpload from './components/SupplementUpload';
import SetupChat from './components/SetupChat';
import Nav from './components/Nav';

const VIEWS = Object.freeze({
  CREATE: 'create',
  SUPPLEMENT: 'supplement',
  REVIEW: 'review',
  CHAT: 'chat',
});

export default function App() {
  const [view, setView] = useState(VIEWS.CREATE);
  const [courseData, setCourseData] = useState(null);
  const [setupDone, setSetupDone] = useState(false);
  const [revisiting, setRevisiting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/preferences', { signal: controller.signal })
      .then((res) => { if (res.ok) setSetupDone(true); })
      .catch((err) => {
        if (err.name !== 'AbortError') console.error('Failed to load preferences:', err);
      });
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
    setRevisiting(false);
    setCourseData(null);
    setView(VIEWS.CREATE);
  }

  // courseData is null when revisiting from Nav (no active course); SetupChat handles both cases.
  function handleRevisit() {
    setRevisiting(true);
    setView(VIEWS.CHAT);
  }

  return (
    <>
      <Nav setupDone={setupDone} onRevisit={handleRevisit} />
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
      </div>
    </>
  );
}
