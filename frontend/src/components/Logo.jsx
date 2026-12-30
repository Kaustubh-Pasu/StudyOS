// An open book with a dot above it: someone reading. The same drawing as public/favicon.svg.
export default function Logo() {
  return (
    <svg className="logo" viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id="logo-blue" x2="0" y2="1">
          <stop stopColor="#2f95ff" />
          <stop offset="1" stopColor="#0066d6" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="7.4" fill="url(#logo-blue)" />
      <circle cx="16" cy="9.7" r="3.2" fill="#fff" />
      <path fill="#fff" d="M16 25.2c-2.5-2-5.6-2.9-9.2-2.8a.8.8 0 0 1-.8-.8v-6.3a.8.8 0 0 1 .8-.8c3.7-.1 6.8.8 9.2 2.9 2.4-2.1 5.5-3 9.2-2.9a.8.8 0 0 1 .8.8v6.3a.8.8 0 0 1-.8.8c-3.6-.1-6.7.8-9.2 2.8z" />
    </svg>
  );
}
