const PATHS = {
  today: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3.2 2" /></>,
  calendar: <><rect x="3.5" y="4.5" width="17" height="16" rx="3" /><path d="M3.5 9.5h17M8 2.8v3.4M16 2.8v3.4" /></>,
  courses: <><path d="M12 6.5C10 4.8 7 4.2 3.5 4.5v13.6c3.5-.3 6.5.3 8.5 2 2-1.7 5-2.3 8.5-2V4.5C17 4.2 14 4.8 12 6.5z" /><path d="M12 6.5v13.6" /></>,
  settings: <><path d="M4 7h9M18.5 7H20M4 17h1.5M11 17h9" /><circle cx="15.8" cy="7" r="2.5" /><circle cx="8.2" cy="17" r="2.5" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  tune: <><path d="M20 12a8 8 0 1 1-2.3-5.6" /><path d="M20 3.5v4h-4" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4" /></>,
  moon: <path d="M20 13.5A8 8 0 1 1 10.5 4a6.5 6.5 0 0 0 9.5 9.5z" />,
  auto: <><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none" /></>,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  left: <path d="M14.5 5.5L8 12l6.5 6.5" />,
  right: <path d="M9.5 5.5L16 12l-6.5 6.5" />,
  up: <path d="M5.5 14.5L12 8l6.5 6.5" />,
  down: <path d="M5.5 9.5L12 16l6.5-6.5" />,
  flame: <path d="M12 3c.5 3.5 5.5 5.5 5.5 11a5.5 5.5 0 0 1-11 0c0-2 .8-3.5 2-4.8.3 1.6 1 2.3 1.8 2.6C9.8 8.5 10.5 5 12 3z" />,
  file: <><path d="M6.5 3h7l5 5v11a2 2 0 0 1-2 2h-10a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" /><path d="M13.5 3v5h5M8.5 13h7M8.5 16.5h5" /></>,
  photo: <><rect x="3" y="5" width="18" height="14.5" rx="3" /><circle cx="8.5" cy="10" r="1.7" /><path d="M4 17.5l5-4.5 3.5 3 3.5-3.5 4.5 4" /></>,
  text: <path d="M5 6h14M5 10.5h14M5 15h9" />,
  send: <path d="M5 12h13M12.5 6l6 6-6 6" />,
  flag: <><path d="M6 21V4" /><path d="M6 4.5c4-2 7 2 12 0v8c-5 2-8-2-12 0" /></>,
  alert: <><path d="M12 4L2.8 19.5h18.4z" /><path d="M12 10v4.5M12 17.2v.1" /></>,
  play: <path d="M8 5.5v13l10.5-6.5z" />,
  pause: <path d="M8.5 5.5v13M15.5 5.5v13" />,
  stop: <rect x="6.5" y="6.5" width="11" height="11" rx="2" />,
  recall: <><rect x="3.5" y="8" width="13" height="11.5" rx="2.5" /><path d="M7.5 4.5h10a3 3 0 0 1 3 3v8" /></>,
  progress: <path d="M4.5 20v-6M10 20V9M15.5 20v-8M20.5 20V4.5" />,
  search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5l5 5" /></>,
  bell: <><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z" /><path d="M10 21h4" /></>,
  link: <><path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>,
  later: <path d="M4 12h11M10.5 6.5L16 12l-5.5 5.5M20 5.5v13" />,
  trash: <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13" />,
  spark: <path d="M12 3l2 6.5 6.5 2.5-6.5 2.5L12 21l-2-6.5L3.5 12 10 9.5z" />,
};

// A line icon that takes the size and color of the text around it. It is decoration only:
// a button that shows nothing else needs an aria-label.
export default function Icon({ name }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  );
}
