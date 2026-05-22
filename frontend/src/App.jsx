import { useState } from 'react';
import CourseCreation from './components/CourseCreation';
import ConceptReview from './components/ConceptReview';
import SupplementUpload from './components/SupplementUpload';

export default function App() {
  const [view, setView] = useState('create');
  const [courseData, setCourseData] = useState(null);

  function handleUploadSuccess(data) {
    setCourseData(data);
    setView(data.flaggedModules?.length > 0 ? 'supplement' : 'review');
  }

  function handleSupplementSuccess(data) {
    setCourseData(data);
    setView('review');
  }

  function handleConfirm() {
    setView('create');
    setCourseData(null);
  }

  return (
    <div className="app">
      {view === 'create' && <CourseCreation onSuccess={handleUploadSuccess} />}
      {view === 'supplement' && courseData && (
        <SupplementUpload courseData={courseData} onSuccess={handleSupplementSuccess} />
      )}
      {view === 'review' && courseData && (
        <ConceptReview courseData={courseData} onConfirm={handleConfirm} />
      )}
    </div>
  );
}
