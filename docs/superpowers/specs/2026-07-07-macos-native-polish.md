# macOS-Native Polish Plan — StudyOS Desktop

**Date:** 2026-07-07
**Status:** Ready to execute (after the web frontend redesign, Phases 1–6)
**Depends on:** `feat/frontend-redesign` (the sidebar shell, tokens, and light/dark theming this plan builds on)

> The StudyOS desktop app is an Electron shell (`desktop/`) that forks the Express
> backend and loads the **same** built React frontend same-origin. So the frontend
> redesign already upgraded the desktop app for free. This plan covers the small,
> separable **native-feel** work that only makes sense in the Electron shell — a
> frameless title bar, sidebar vibrancy, and OS theme sync — plus the few hooks the
> web redesign already planted for it.

---

## 1. Current state

- `desktop/main.js` creates a standard `BrowserWindow` (`1200×800`, `minWidth 800`),
  no custom `titleBarStyle` — so macOS draws the default opaque title bar above our
  sidebar, which looks bolted-on next to the Notion-style shell.
- The backend serves the frontend and data same-origin; `nativeTheme` is not wired
  to anything; there is no vibrancy, no window-state persistence, and the app/dock
  icon is whatever `electron-builder.yml` currently ships.

## 2. Hooks the web redesign already planted (no further web work needed)

| Hook | Where | Purpose |
|---|---|---|
| `.app-region-drag` on the sidebar brand strip | `Sidebar.jsx` + `index.css` | Makes the sidebar top draggable; interactive children are `-webkit-app-region: no-drag`. |
| `--titlebar-inset` CSS var (defaults `0`) | `index.css` `.sidebar__brand { padding-left: calc(... + var(--titlebar-inset,0px)) }` | Reserve space for traffic lights when the desktop app sets it. |
| `color-scheme` + single `#theme-color` meta | `index.html` + `lib/theme.js` | Correct form-control / chrome tint per theme. |
| Full light/dark token system + `data-theme` | `index.css` + `lib/theme.js` | The renderer can already switch themes; the shell just needs to sync the OS side. |

## 3. Native polish tasks (in `desktop/` unless noted)

### T1 — Frameless, macOS-inset title bar
`main.js` `createWindow`: add
```js
titleBarStyle: 'hiddenInset',
trafficLightPosition: { x: 16, y: 18 }, // vertically center in the 56px brand strip
```
Then tell the renderer to reserve the traffic-light inset: expose a flag via
`preload.js` (`contextBridge.exposeInMainWorld('studyos', { isDesktop: true })`) and,
on the web side, when `window.studyos?.isDesktop`, set `document.documentElement.style
.setProperty('--titlebar-inset', '68px')` (once, in `main.jsx` or `lib/theme.js`).
Net effect: the sidebar's "StudyOS" wordmark shifts right of the traffic lights and
the whole strip drags the window.

### T2 — Sidebar vibrancy (translucent material)
`main.js`: `vibrancy: 'sidebar'`, `visualEffectState: 'active'`, and
`backgroundColor: '#00000000'` so the material shows through. Add a desktop-only CSS
hook (`html.is-desktop .sidebar { background: transparent }` gated by the same
`isDesktop` flag adding an `is-desktop` class) so the macOS sidebar material shows
instead of the flat `--surface`. Keep a solid fallback for non-vibrancy platforms.
Verify text contrast over the material in both OS themes.

### T3 — OS ↔ app theme sync (both directions)
- **OS → app:** on launch, read `nativeTheme.shouldUseDarkColors`; if the user's
  stored `studyos-theme` is `system`, the renderer already follows
  `prefers-color-scheme`, which Chromium derives from the OS — so this mostly works
  already. Confirm `nativeTheme` changes propagate to the `prefers-color-scheme`
  media query inside the `BrowserWindow` (they do in modern Electron).
- **app → OS:** when the user picks an explicit Light/Dark in-app, the window chrome
  (traffic lights, vibrancy) should match. Send the chosen theme over the
  `contextBridge` to main and set `nativeTheme.themeSource = 'light' | 'dark' | 'system'`.
  This keeps the traffic-light glyphs and the sidebar vibrancy tint aligned with the
  rendered UI.

### T4 — App/dock icon + window chrome
- Ship a proper `.icns` app icon via `electron-builder.yml` `mac.icon` (a simple
  rounded-square "S" mark matching the sidebar logo gradient).
- Set `backgroundColor` per resolved theme on the window so there's no white flash
  before first paint (pair with the existing pre-paint theme script).

### T5 — Window state persistence (small, high-polish)
Persist window size/position/maximized between launches (a tiny JSON in
`app.getPath('userData')`, or the `electron-window-state` pattern implemented by hand
to avoid a dependency, consistent with this repo's "no unnecessary deps" stance).

### T6 — Native application menu (optional)
A minimal `Menu` with the standard macOS app menu + Edit (for copy/paste in inputs)
+ View (reload/devtools in dev). Currently the app inherits Electron's default menu;
a small custom one removes dev-only items from the shipped build.

## 4. Sequencing & effort

1. T1 (title bar + inset) — the biggest visual win, ~2h.
2. T3 (theme sync) — ~1–2h, mostly wiring `contextBridge` + `nativeTheme`.
3. T2 (vibrancy) — ~2h incl. contrast checks; ship behind the `is-desktop` hook.
4. T4 (icon + bg) — ~1h.
5. T5, T6 — optional polish, ~1–2h each.

Total core (T1–T4): ~1 day. No web-redesign rework required — only the small
`isDesktop`/`--titlebar-inset`/`is-desktop` wiring, which is additive.

## 5. Verification

- `cd desktop && npm run dist` (builds the `.app`), launch it, and check:
  traffic lights sit centered in the sidebar strip and don't overlap the wordmark;
  the whole brand strip drags the window; the sidebar shows vibrancy; switching the
  in-app theme flips the window chrome; no white flash on launch; the dock icon is
  the StudyOS mark.
- Confirm the **browser** build is unaffected (all `isDesktop` behavior is gated on
  the `preload` flag, absent on the web).
- Backend and data flow are untouched — no new IPC beyond the theme + isDesktop bridge.

## 6. Out of scope

Auto-update, notarization/signing, Windows/Linux chrome, and any backend changes —
tracked separately if the app is ever distributed beyond local use.
