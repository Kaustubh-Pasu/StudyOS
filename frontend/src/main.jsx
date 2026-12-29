import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import { startReminders } from './lib/reminders.js';
import '@fontsource-variable/archivo/wdth.css';
import './index.css';

startReminders();

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
