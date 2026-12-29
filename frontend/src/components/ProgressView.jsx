import { useState } from 'react';
import GradesPanel from './GradesPanel';
import InsightsPanel from './InsightsPanel';

const TABS = [
  { key: 'insights', label: 'Study time' },
  { key: 'grades', label: 'Grades' },
];

// What the work has added up to: study time and recall, or grades.
export default function ProgressView({ onOpenTopic }) {
  const [tab, setTab] = useState('insights');
  const [gradesOpened, setGradesOpened] = useState(false);

  function showTab(next) {
    setTab(next);
    if (next === 'grades') setGradesOpened(true);
  }

  return (
    <div className="screen">
      <div className="screen-head">
        <h1>Progress</h1>
        <div className="toggle" role="group" aria-label="Progress view">
          {TABS.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              className={tab === key ? 'active' : ''}
              aria-pressed={tab === key}
              onClick={() => showTab(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {tab === 'insights' && <InsightsPanel onOpenTopic={onOpenTopic} />}
      {gradesOpened && (
        <div hidden={tab !== 'grades'}>
          <GradesPanel />
        </div>
      )}
    </div>
  );
}
