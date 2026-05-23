import { useState, useEffect } from 'react';
import CourseCreation from './components/CourseCreation';
import ConceptReview from './components/ConceptReview';
import SupplementUpload from './components/SupplementUpload';
import SetupChat from './components/SetupChat';
import Nav from './components/Nav';

export default function App() {
  const [view, setView] = useState('create');
  const [courseData, setCourseData] = useState(null);
  const [setupDone, setSetupDone] = useState(false);
  const [revisiting, setRevisiting] = useState(false);

  useEffect(() => {
    fetch('/preferences')
      .then((res) => { if (res.ok) setSetupDone(true); })
      .catch(() => {});
  }, []);

  function handleUploadSuccess(data) {
    setCourseData(data);
    setView(data.flaggedModules?.length > 0 ? 'supplement' : 'review');
  }

  function handleSupplementSuccess(data) {
    setCourseData(data);
    setView('review');
  }

  function handleConfirm() {
    setRevisiting(false);
    setView('chat');
  }

  function handleSetupComplete() {
    setSetupDone(true);
    setRevisiting(false);
    setCourseData(null);
    setView('create');
  }

  function handleRevisit() {
    setRevisiting(true);
    setView('chat');
  }

  return (
    <>
      <Nav setupDone={setupDone} onRevisit={handleRevisit} />
      <div className="app">
        {view === 'create' && <CourseCreation onSuccess={handleUploadSuccess} />}
        {view === 'supplement' && courseData && (
          <SupplementUpload courseData={courseData} onSuccess={handleSupplementSuccess} />
        )}
        {view === 'review' && courseData && (
          <ConceptReview courseData={courseData} onConfirm={handleConfirm} />
        )}
        {view === 'chat' && (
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
