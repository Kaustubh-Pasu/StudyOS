// API_BASE points directly at the backend, bypassing the Vite dev proxy.
// Set VITE_API_BASE in .env.local for development; leave empty in production
// if frontend and backend share an origin.
export const API_BASE = import.meta.env.VITE_API_BASE ?? 'http://localhost:3001';
