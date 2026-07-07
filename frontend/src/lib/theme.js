import { useState, useEffect, useCallback } from 'react';

const KEY = 'studyos-theme'; // 'system' | 'light' | 'dark'
const ORDER = ['system', 'light', 'dark'];

function resolvedBg(theme) {
  const dark = theme === 'dark' || (theme === 'system' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches);
  return dark ? '#191918' : '#f7f7f5';
}

// Applies the theme to <html> and keeps the theme-color meta in sync with the
// actually-rendered background (so OS chrome matches even on an explicit override).
function apply(theme) {
  const root = document.documentElement;
  if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
  else delete root.dataset.theme;
  let meta = document.getElementById('theme-color');
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    meta.id = 'theme-color';
    document.head.appendChild(meta);
  }
  meta.setAttribute('content', resolvedBg(theme));
}

export function useTheme() {
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem(KEY) || 'system'; } catch { return 'system'; }
  });

  useEffect(() => {
    apply(theme);
    try { localStorage.setItem(KEY, theme); } catch { /* ignore */ }
  }, [theme]);

  // When following the OS, re-sync the meta color if the OS flips.
  useEffect(() => {
    if (theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => apply('system');
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [theme]);

  const cycle = useCallback(() => {
    setTheme((t) => ORDER[(ORDER.indexOf(t) + 1) % ORDER.length]);
  }, []);

  return { theme, setTheme, cycle };
}
