// API_BASE points directly at the backend, bypassing the Vite dev proxy.
// Set VITE_API_BASE in .env.local for development; leave empty in production
// if frontend and backend share an origin.
export const API_BASE = import.meta.env.VITE_API_BASE ?? 'http://localhost:3001';

// Calls the backend and returns its JSON. Throws the server's own message when
// it sends one, and `fallbackError` otherwise. The error's `status` is the HTTP status.
export async function requestJSON(path, options, fallbackError) {
  const res = await fetch(`${API_BASE}${path}`, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw Object.assign(new Error(data.error || fallbackError), { status: res.status });
  }
  return data;
}

export function sendJSON(path, method, body, fallbackError) {
  const options = {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
  return requestJSON(path, options, fallbackError);
}
