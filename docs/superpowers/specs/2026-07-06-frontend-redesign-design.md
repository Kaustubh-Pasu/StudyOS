# StudyOS Frontend Redesign — Design & Layout Spec

**Date:** 2026-07-06
**Status:** Approved for implementation
**Owner:** Frontend redesign (orchestrated)

> Goal: give StudyOS a **beautiful, minimalist, Notion-style dashboard** UI —
> a left sidebar + a "Today" home + refined, tokenised styling across every
> screen, in **light and dark** themes — without changing the stack. The same
> build is wrapped by the Electron macOS app, so this also upgrades the desktop
> app; a short macOS-native polish plan follows separately.

---

## 1. Non-negotiable constraints

These come from `CLAUDE.md` / `docs/FRONTEND.md` and must hold in every task:

- **Stack unchanged:** Vite 5 + React 18, **plain JSX (no TypeScript)**.
- **One stylesheet:** everything styles off `frontend/src/index.css`. **No Tailwind,
  no component library, no CSS modules, no CSS-in-JS, no new runtime deps.**
- Theming is achieved with **CSS custom properties (design tokens)** in that one
  file — fully in-bounds.
- Every backend call uses `API_BASE` from `frontend/src/lib/api.js`. Never hardcode
  an origin.
- **BEM-ish class naming** (`.block`, `.block--modifier`, second class for the
  modifier). **Re-skin existing class names through tokens** wherever possible
  (`.btn-primary`, `.task-card`, `.chat-bubble`, `.calendar-cell`, `.course-card`,
  `.modal`, `.toggle` …) so component diffs stay small and low-risk; add *new*
  classes only for genuinely new structure (`.app-shell`, `.sidebar`, `.dashboard`,
  `.stat-tile`, `.progress-ring`, …).
- State stays local (no Redux/Context store) — matches the existing `App.jsx`
  view-state pattern. A tiny theme hook + `localStorage` is the only new shared
  concern.

---

## 2. Design principles

1. **Content-first calm.** The plan is the hero; chrome recedes. Whitespace and
   typography do the separating — not heavy borders or boxes.
2. **One neutral system + one accent.** A single warm-neutral ramp plus one
   restrained **indigo** accent. Color means something (done = green, urgent =
   amber/red); it is never decoration.
3. **Dashboard-first.** A new **Today** home answers "what do I study right now?"
   in one glance — progress, today's tasks, what's coming.
4. **Native on macOS.** System font, light **and** dark, quiet motion, subtle
   depth. It should feel at home in a desktop window.
5. **Every state designed.** Loading = skeletons, empty = friendly + actionable,
   error = clear + recoverable. No dead ends.
6. **Accessible by default.** WCAG AA contrast, always-visible focus rings,
   full keyboard nav, `prefers-reduced-motion` respected.
7. **Low-risk re-skin.** Prefer tokenising existing markup over rewrites; keep the
   view-state machine and data flow intact.

---

## 3. Information architecture — the app shell

Replace the sticky **top nav** (`Nav.jsx`) with a **left sidebar** (Notion/Linear
pattern) + a scrolling main content area.

```
┌───────────────┬────────────────────────────────────────────┐
│  ◆ StudyOS    │  [ screen header: title + actions ]          │  ← drag region (mac)
│               │                                              │
│  ◎ Today      │                                              │
│  ▤ Schedule   │        main content (max-width ~1000px,      │
│  ▦ Courses    │        centered, generous padding)           │
│               │                                              │
│  COURSES      │                                              │
│  • CS 101     │                                              │
│  • MATH 1225  │                                              │
│  + Add course │                                              │
│               │                                              │
│  ⟳ Revisit    │                                              │
│  ─────────    │                                              │
│  ⚙ Settings   │                                              │
│  ☾ Theme      │                                              │
└───────────────┴────────────────────────────────────────────┘
```

**Sidebar regions (top → bottom):**

| Region | Contents | Notes |
|---|---|---|
| Brand | Logo mark + "StudyOS" wordmark | This strip is the macOS **drag region** (`app-region: drag`), with left inset reserved for traffic lights in the desktop build. |
| Primary nav | **Today**, **Schedule**, **Courses** (icon + label) | Active item = accent tint bg + accent text + left accent bar. Schedule/Today only enabled once a schedule exists; otherwise nav still shows but routes to the relevant empty state. |
| Courses list | Live from `GET /courses` — color dot + name per course; **+ Add course** | Clicking a course → Courses view. Collapses/scrolls if long. |
| Footer | **Revisit setup** (only when `setupDone`), divider, **Settings**, **Theme toggle** (sun/moon/system) | Pinned to bottom. |

**View mapping (`App.jsx` `VIEWS`):**

| Sidebar destination | View | Component |
|---|---|---|
| Today | `DASHBOARD` *(new)* | `Dashboard.jsx` *(new)* — default landing when `scheduleReady` |
| Schedule | `SCHEDULE` | `ScheduleView.jsx` |
| Courses | `COURSES` | `CoursesView.jsx` |
| + Add course | `CREATE` → `SUPPLEMENT?` → `REVIEW` → `CHAT` | existing wizard chain |
| Revisit setup | `CHAT` (`revisiting`) | `SetupChat.jsx` |
| Settings | `SETTINGS` | `Settings.jsx` |

The **wizard views** (`CREATE / SUPPLEMENT / REVIEW / CHAT`) are not top-level nav
items; they render in the main area (sidebar still visible) and are reached via
"Add course" / "Revisit setup". Landing logic: if `scheduleReady` → `DASHBOARD`;
else if any course exists but no schedule → `COURSES`; else → `CREATE` (first-run).

**Responsive behavior:**

- **≥ 880px:** full sidebar (240px).
- **640–879px:** sidebar collapses to a **60px icon rail** (labels hidden, tooltips
  on hover/focus).
- **< 640px:** sidebar hidden behind a slim top bar with a hamburger that opens it
  as an overlay **drawer** (backdrop, Esc to close, focus-trapped).

---

## 4. Design tokens (paste-ready)

Drop these at the very top of `index.css`. Light is the default; dark applies via
both the OS preference **and** an explicit `[data-theme="dark"]` on `<html>` (the
toggle sets the attribute; absence of the attribute falls back to the media query).

```css
:root {
  /* ── Neutrals (warm) ── */
  --bg:            #f7f7f5;   /* app background */
  --surface:       #ffffff;   /* cards, sidebar, inputs */
  --surface-2:     #fbfbfa;   /* subtle raised / striped fill */
  --surface-hover: #f0f0ed;   /* row/nav hover */
  --border:        #e7e7e2;   /* default hairline */
  --border-strong: #d7d7d0;   /* inputs, stronger dividers */
  --text:          #1a1a17;   /* primary */
  --text-2:        #5c5c54;   /* secondary */
  --text-3:        #6e6e66;   /* tertiary / muted / placeholder (AA on surface+bg) */

  /* ── Accent (indigo) ── */
  --accent:        #4f46e5;
  --accent-hover:  #4338ca;
  --accent-active: #3730a3;
  --accent-fg:     #ffffff;   /* text on accent */
  --accent-tint:   #eef2ff;   /* active nav bg, soft highlight */
  --accent-tint-2: #e0e7ff;
  --accent-text:   #4f46e5;   /* accent used AS text — AA on surface & --accent-tint */

  /* ── Semantic ── */
  --success:      #15803d;  --success-tint: #eaf7ee;  --success-fg: #14532d;
  --warning:      #b45309;  --warning-tint: #fdf6e7;  --warning-fg: #92400e;
  --danger:       #dc2626;  --danger-tint:  #fdeeee;  --danger-fg:  #991b1b;
  --info:         #2563eb;  --info-tint:    #eef4ff;

  /* ── Elevation ── */
  --shadow-sm: 0 1px 2px rgba(24,24,20,.05);
  --shadow-md: 0 2px 8px rgba(24,24,20,.07), 0 1px 2px rgba(24,24,20,.04);
  --shadow-lg: 0 12px 40px rgba(24,24,20,.14);

  /* ── Typography ── */
  --font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --font-mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;

  /* ── Spacing (4px base) ── */
  --space-1:4px;  --space-2:8px;  --space-3:12px; --space-4:16px;
  --space-5:20px; --space-6:24px; --space-8:32px; --space-10:40px;
  --space-12:48px; --space-16:64px;

  /* ── Radii ── */
  --radius-sm:6px; --radius-md:9px; --radius-lg:12px; --radius-xl:16px; --radius-full:999px;

  /* ── Motion ── */
  --dur-fast:120ms; --dur:180ms; --dur-slow:280ms;
  --ease: cubic-bezier(.2,0,0,1);
  --ease-out: cubic-bezier(.16,1,.3,1);

  /* ── Focus ── */
  --ring: 0 0 0 3px rgba(79,70,229,.35);

  --sidebar-w: 240px;
  color-scheme: light;
}

/* Dark: apply on explicit toggle OR OS preference (when no explicit light set) */
:root[data-theme="dark"] {
  --bg:            #191918;
  --surface:       #212121;
  --surface-2:     #262625;
  --surface-hover: #2c2c2a;
  --border:        #302f2d;
  --border-strong: #3c3b38;
  --text:          #ededea;
  --text-2:        #b0afa6;
  --text-3:        #908f86;

  --accent:        #7b78f0;
  --accent-hover:  #8b88f5;
  --accent-active: #9d9af8;
  --accent-fg:     #17161f;
  --accent-tint:   #23213a;
  --accent-tint-2: #2c2a48;
  --accent-text:   #9d9af8;   /* lighter accent for text on dark — AA on --accent-tint */

  --success:      #34d17a;  --success-tint: #16241c;  --success-fg: #7ee2a8;
  --warning:      #e0a53b;  --warning-tint: #2a2213;  --warning-fg: #f0c674;
  --danger:       #f4796b;  --danger-tint:  #2c1a18;  --danger-fg:  #f7a99f;
  --info:         #6ea8ff;  --info-tint:    #172233;

  --shadow-sm: 0 1px 2px rgba(0,0,0,.4);
  --shadow-md: 0 2px 10px rgba(0,0,0,.45);
  --shadow-lg: 0 16px 48px rgba(0,0,0,.55);

  --ring: 0 0 0 3px rgba(123,120,240,.45);
  color-scheme: dark;
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    /* mirror the dark block for OS-driven dark when no explicit choice */
    --bg:#191918; --surface:#212121; --surface-2:#262625; --surface-hover:#2c2c2a;
    --border:#302f2d; --border-strong:#3c3b38;
    --text:#ededea; --text-2:#b0afa6; --text-3:#908f86;
    --accent:#7b78f0; --accent-hover:#8b88f5; --accent-active:#9d9af8; --accent-fg:#17161f;
    --accent-tint:#23213a; --accent-tint-2:#2c2a48; --accent-text:#9d9af8;
    --success:#34d17a; --success-tint:#16241c; --success-fg:#7ee2a8;
    --warning:#e0a53b; --warning-tint:#2a2213; --warning-fg:#f0c674;
    --danger:#f4796b; --danger-tint:#2c1a18; --danger-fg:#f7a99f;
    --info:#6ea8ff; --info-tint:#172233;
    --shadow-sm:0 1px 2px rgba(0,0,0,.4); --shadow-md:0 2px 10px rgba(0,0,0,.45); --shadow-lg:0 16px 48px rgba(0,0,0,.55);
    --ring:0 0 0 3px rgba(123,120,240,.45);
    color-scheme: dark;
  }
}

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { transition: none !important; animation: none !important; }
}
```

> **Implementer note:** the dark palette is defined in **two** places (the
> `[data-theme="dark"]` block and the `prefers-color-scheme` media query) so both an
> explicit toggle and the bare OS setting resolve to dark — keep them in sync, with a
> comment in the CSS saying so. The type scale is applied via element + class rules
> (below), not as separate tokens, to match the existing flat CSS style.

**Type scale** (rem @ 16px base):

| Role | Size | Weight | Line-height | Used for |
|---|---|---|---|---|
| display | 2rem | 700 | 1.15 | dashboard greeting |
| h1 | 1.5rem | 700 | 1.2 | screen titles |
| h2 | 1.125rem | 600 | 1.3 | section / card titles |
| h3 | 1rem | 600 | 1.35 | sub-headers |
| body | 0.9375rem | 400 | 1.55 | default text |
| body-sm | 0.875rem | 400 | 1.5 | secondary text |
| caption | 0.8125rem | 500 | 1.4 | meta, labels |
| eyebrow | 0.75rem | 600 | 1.3 | UPPERCASE section labels, letter-spacing .04em |

---

## 5. Component patterns

Naming + states (default / hover / active / disabled / focus-visible). Reuse
existing classes where noted; add new ones for new structure.

- **`.app-shell`** — CSS grid: `grid-template-columns: var(--sidebar-w) 1fr;`
  `min-height:100vh`. Collapses per §3 breakpoints. Main area: `.app-main` with a
  centered `.app-container` (`max-width:1000px`, padding `--space-8`).
- **`.sidebar`** — `background:var(--surface)`; right `1px solid var(--border)`;
  flex column; `.sidebar__brand` (drag region), `.sidebar__nav`, `.sidebar__courses`,
  `.sidebar__footer` (margin-top:auto).
- **`.nav-item`** — icon + label row, `radius-md`, `--space-2` padding.
  hover → `--surface-hover`; **`.nav-item--active`** → `background:var(--accent-tint)`,
  `color:var(--accent)`, 3px left accent bar; focus-visible → `box-shadow:var(--ring)`.
- **`.card` / surfaces** — `background:var(--surface)`, `1px solid var(--border)`,
  `radius-lg`, `--shadow-sm`. Hover-elevating cards add `--shadow-md` on hover.
  (Existing `.module-card`, `.course-card`, `.prefs-summary`, `.task-card` fold into
  this look via tokens.)
- **`.section-header`** — eyebrow or `h2` + optional action on the right (space-between).
- **`.stat-tile`** — dashboard KPI: label (eyebrow, `--text-3`), big value (`display`/`h1`),
  optional sublabel or mini progress. `background:var(--surface)`, `radius-lg`,
  `--shadow-sm`. Grid: `repeat(auto-fit, minmax(180px,1fr))`.
- **`.progress-ring`** — inline SVG donut; `--accent` stroke on a `--border` track;
  percent or `n/m` centered. Reusable `ProgressRing.jsx` (size + value props).
- **`.progress-bar`** — track `--surface-hover` / `--border`, fill `--accent`
  (or `--success` when 100%), `radius-full`, height 6–8px, width animates on change.
- **`.task-card`** *(reuse)* — concept name (`h3`), meta row (course · difficulty dots),
  right-side complete affordance. **Done** = `.task-card--done`: `--success` check,
  reduced opacity, str/muted title. Complete control: **checkbox-style circle** button
  (hover fills `--accent`).
- **Buttons:** `.btn-primary` *(reuse — retint to accent)* solid `--accent` / `--accent-fg`,
  hover `--accent-hover`. **`.btn-secondary`** = `--surface` + `1px --border-strong`
  text `--text`. **`.btn-ghost`** = transparent, hover `--surface-hover`.
  **`.btn-danger`** = danger-tinted (reuse `.btn-delete` semantics). All: `radius-md`,
  focus-visible ring, `:disabled{opacity:.45}`.
- **Inputs / textarea** *(reuse element selectors)* — `background:var(--surface)`,
  `1px solid var(--border-strong)`, `radius-md`; focus → border `--accent` + `--ring`.
  Placeholder `--text-3`.
- **`.segmented`** *(evolve `.toggle`)* — pill group; active segment = `--surface`
  raised on a `--surface-hover` track (or accent for on/off). Used for Day/Calendar,
  PDF/Paste.
- **`.badge` / `.pill`** — small status chip: neutral, `--success-tint`/`--warning-tint`/
  `--accent-tint` variants with matching `-fg` text. (Reuse `.all-done-badge`,
  `.calendar-task-count`.)
- **`.chat-bubble`** *(reuse)* — user = `--accent` bg / `--accent-fg`; bot =
  `--surface-2` / `--text`. Tighten radii, keep tail corners.
- **`.modal`** *(reuse)* — `--surface`, `radius-xl`, `--shadow-lg`, backdrop
  `rgba(0,0,0,.45)` + slight blur; header/footer dividers `--border`. Esc closes,
  focus-trapped, `role="dialog"`.
- **`.empty-state`** — centered: soft icon/emoji, one line of copy `--text-2`, one
  primary action. Replaces bare `.empty-day` / `.empty-courses` text.
- **`.skeleton`** — `--surface-hover` block with a subtle shimmer (disabled under
  reduced-motion); used for dashboard/schedule/courses loading instead of "Loading…".
- **`.tooltip`** — for icon-only controls (collapsed sidebar, theme toggle);
  `title` attribute minimum, optional styled tooltip.
- **Theme toggle** — a `.btn-ghost` icon button cycling **system → light → dark**;
  reflects state with sun/moon/auto glyph; persists to `localStorage("studyos-theme")`.

---

## 6. Screen-by-screen layout

### 6.1 Today / Dashboard (NEW — `Dashboard.jsx`)
Primary landing once a schedule exists.

- **Header:** `display` greeting ("Good morning" by local hour) + long date; right:
  **Reschedule** (`.btn-secondary`, opens the existing `RescheduleModal`).
- **Stat row** (`.stat-tile` grid, 4-up → 2-up → 1-up):
  1. **Today's progress** — `n/m` concepts + mini `.progress-ring`. *(schedule[today])*
  2. **Streak** — consecutive prior days with ≥1 task where all tasks done. *(schedule)*
  3. **Active courses** — count. *(courses)*
  4. **Next assessment** — "Midterm · in 4d" (soonest future assessment across
     courses). *(needs assessment dates — see §7 backend read)*
- **Today's tasks** (main column): section header + `.task-card` list for `today`,
  with a `.progress-bar` under the header; `.empty-state` ("Nothing scheduled today —
  you're all caught up 🎉") when none, or an "Add a course" CTA on first run.
- **Upcoming** (aside on ≥900px, else stacked): a compact 7-day agenda from the
  schedule (date → task count) + any assessments in range as `.badge`s.
- **Per-course progress**: one `.card` per course with a `.progress-bar` of
  `completedConceptsForCourse / conceptCount`. *(completed = distinct completed tasks
  for that courseId across the schedule; total = `conceptCount` from `/courses`)*.
- Layout: `.dashboard` grid — full-width stat row, then a 2-col
  (`minmax(0,1fr) 320px`) main/aside that collapses to 1-col < 900px.

### 6.2 Schedule (`ScheduleView.jsx` + `CalendarView.jsx`)
- Header: `h1` "Schedule" + `.segmented` Day/Calendar + **Reschedule**.
- **Day:** date nav (‹ label ›, "Today" pill when current) → `.progress-bar` + counts
  → `.task-card` list → `.empty-state` when empty.
- **Calendar:** month nav; 7-col grid of `.calendar-cell`. States via tokens:
  today = `--accent` fill, has-work = `--accent-tint`, all-done = `--success-tint`,
  task-count `.badge`. Keep `lib/calendar.js` logic untouched.

### 6.3 Courses (`CoursesView.jsx`)
- Header: `h1` "Courses" + **Add course** (`.btn-primary`).
- **Grid** of `.course-card` (2-col ≥760px, 1-col below): color dot + name (`h2`),
  meta (`n modules · n concepts · n assessments`), a `.progress-bar`, "Added {date}",
  and a `.btn-ghost`/`.btn-danger` **Delete** (keep confirm). `.empty-state` when none.

### 6.4 Setup wizard (forms/chat — narrower reading column ~640px)
- **CourseCreation** — one `.card`: name input + `.segmented` PDF/Paste + file/textarea
  + `.btn-primary`. Friendly first-run intro line.
- **ConceptReview** — `.module-card`s; concept rows become clean `.concept-item`
  (name input flush, difficulty as dots/`.badge`, reorder/remove as `.btn-ghost`
  icon buttons). Sticky "Confirm & Save" action.
- **SupplementUpload** — flagged modules as `.badge`/warning list; same upload card;
  primary "Extract Concepts" + secondary "Proceed to Review".
- **SetupChat** — `.chat-thread` with tokenised bubbles + typing indicator; on
  completion, `.prefs-summary` card + "Generate Schedule" `.btn-primary`.

### 6.5 Settings (`Settings.jsx`)
- One `.card`: API-key (password) + Model (optional) inputs, save `.btn-primary`,
  inline success/error. Add a **Theme** row (System/Light/Dark `.segmented`) mirroring
  the sidebar toggle. Keep the missing-key nudge banner (retinted to `--warning-tint`).

### 6.6 Reschedule modal (`RescheduleModal.jsx`)
- Tokenised `.modal`: header + close, `.chat-thread`, `.diff-summary` (`--success-tint`)
  when regenerated. Esc + backdrop close, focus trap.

---

## 7. Component / file change map

| File | Change |
|---|---|
| `frontend/src/index.css` | **Big.** Add token blocks (§4), base-element restyle, all component/screen classes. Sequenced across phases. |
| `frontend/index.html` | Add `<meta name="color-scheme" content="light dark">`, `<meta name="theme-color">` (per-theme), and a tiny inline pre-paint script that reads `localStorage("studyos-theme")` and sets `data-theme` to avoid a flash. |
| `frontend/src/App.jsx` | Add `DASHBOARD` view + landing logic; render `<Sidebar>` + `.app-shell`/`.app-main`; pass theme + course list; keep the view-state machine. |
| `frontend/src/components/Nav.jsx` | **Removed**, replaced by `Sidebar.jsx`. |
| `frontend/src/components/Sidebar.jsx` | **New** — nav, courses list, footer, theme toggle, responsive drawer, mac drag region. |
| `frontend/src/components/Dashboard.jsx` | **New** — the Today home (§6.1). |
| `frontend/src/components/ProgressRing.jsx` | **New** — small reusable SVG ring. |
| `frontend/src/lib/theme.js` | **New** — `useTheme()` hook: system/light/dark, `localStorage`, sets `data-theme`, listens to OS changes. |
| `ScheduleView / CalendarView / CoursesView / Settings / CourseCreation / ConceptReview / SupplementUpload / SetupChat / RescheduleModal` | Markup/class updates for the new layout + tokens (mostly additive; logic untouched). |
| **Backend** `routes/courses.js` | Add **`GET /courses/:id`** returning the full course JSON (modules + `assessmentDates`) so the Dashboard can compute upcoming assessments. Path-traversal guard like `DELETE`. Tests + `docs/API.md`. *(Alternative: enrich `GET /courses` with `nextAssessment` — pick one in Phase 3.)* |
| `frontend/src/components/Settings.test.jsx` | Update if markup around the labels changes; keep assertions meaningful. |
| `docs/FRONTEND.md`, `CLAUDE.md` docs index | Update in Phase 6 to describe the sidebar, Dashboard, theme, and token system. |

No new runtime dependencies. `ProgressRing`/ring visuals are hand-rolled SVG.

---

## 8. Reference mockup (sidebar + Today dashboard)

Self-contained; illustrates tokens, sidebar, stat tiles, task rows, progress. Colors
are the light-theme tokens above.

```html
<div style="display:grid;grid-template-columns:240px 1fr;min-height:520px;
     font-family:-apple-system,'Segoe UI',sans-serif;background:#f7f7f5;color:#1a1a17">
  <!-- Sidebar -->
  <aside style="background:#fff;border-right:1px solid #e7e7e2;display:flex;flex-direction:column;padding:16px 12px">
    <div style="display:flex;align-items:center;gap:8px;padding:8px 8px 16px;font-weight:700">
      <span style="width:22px;height:22px;border-radius:7px;background:#4f46e5;display:inline-block"></span> StudyOS
    </div>
    <nav style="display:flex;flex-direction:column;gap:2px">
      <a style="display:flex;gap:10px;padding:8px 10px;border-radius:9px;background:#eef2ff;color:#4f46e5;font-weight:600;font-size:14px">◎ Today</a>
      <a style="display:flex;gap:10px;padding:8px 10px;border-radius:9px;color:#5c5c54;font-size:14px">▤ Schedule</a>
      <a style="display:flex;gap:10px;padding:8px 10px;border-radius:9px;color:#5c5c54;font-size:14px">▦ Courses</a>
    </nav>
    <div style="margin-top:20px;font-size:12px;font-weight:600;letter-spacing:.04em;color:#8a8a80;padding:0 10px">COURSES</div>
    <div style="display:flex;flex-direction:column;gap:2px;margin-top:6px">
      <a style="display:flex;gap:8px;align-items:center;padding:6px 10px;border-radius:9px;color:#5c5c54;font-size:14px"><span style="width:8px;height:8px;border-radius:9px;background:#4f46e5"></span>CS 101</a>
      <a style="display:flex;gap:8px;align-items:center;padding:6px 10px;border-radius:9px;color:#5c5c54;font-size:14px"><span style="width:8px;height:8px;border-radius:9px;background:#15803d"></span>MATH 1225</a>
    </div>
    <div style="margin-top:auto;display:flex;flex-direction:column;gap:2px;padding-top:16px;border-top:1px solid #e7e7e2">
      <a style="padding:8px 10px;border-radius:9px;color:#5c5c54;font-size:14px">⚙ Settings</a>
      <a style="padding:8px 10px;border-radius:9px;color:#5c5c54;font-size:14px">☾ Theme</a>
    </div>
  </aside>
  <!-- Main -->
  <main style="padding:32px;max-width:1000px">
    <div style="font-size:32px;font-weight:700;line-height:1.15">Good afternoon</div>
    <div style="color:#5c5c54;margin-top:4px">Monday, July 6</div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:16px;margin-top:24px">
      <div style="background:#fff;border:1px solid #e7e7e2;border-radius:12px;padding:16px;box-shadow:0 1px 2px rgba(24,24,20,.05)">
        <div style="font-size:12px;font-weight:600;letter-spacing:.04em;color:#8a8a80">TODAY</div>
        <div style="font-size:24px;font-weight:700;margin-top:6px">3 / 5</div>
        <div style="color:#5c5c54;font-size:13px">concepts done</div>
      </div>
      <div style="background:#fff;border:1px solid #e7e7e2;border-radius:12px;padding:16px;box-shadow:0 1px 2px rgba(24,24,20,.05)">
        <div style="font-size:12px;font-weight:600;letter-spacing:.04em;color:#8a8a80">STREAK</div>
        <div style="font-size:24px;font-weight:700;margin-top:6px">6 days</div>
      </div>
      <div style="background:#fff;border:1px solid #e7e7e2;border-radius:12px;padding:16px;box-shadow:0 1px 2px rgba(24,24,20,.05)">
        <div style="font-size:12px;font-weight:600;letter-spacing:.04em;color:#8a8a80">COURSES</div>
        <div style="font-size:24px;font-weight:700;margin-top:6px">2</div>
      </div>
      <div style="background:#fff;border:1px solid #e7e7e2;border-radius:12px;padding:16px;box-shadow:0 1px 2px rgba(24,24,20,.05)">
        <div style="font-size:12px;font-weight:600;letter-spacing:.04em;color:#8a8a80">NEXT UP</div>
        <div style="font-size:24px;font-weight:700;margin-top:6px">4 days</div>
        <div style="color:#b45309;font-size:13px">CS 101 midterm</div>
      </div>
    </div>
    <div style="font-size:12px;font-weight:600;letter-spacing:.04em;color:#8a8a80;margin:28px 0 10px">TODAY'S PLAN</div>
    <div style="display:flex;flex-direction:column;gap:8px">
      <div style="display:flex;align-items:center;justify-content:space-between;background:#fff;border:1px solid #e7e7e2;border-radius:12px;padding:14px 16px">
        <div><div style="font-weight:600">Dynamic arrays</div><div style="color:#8a8a80;font-size:13px">CS 101 · ●●○○○</div></div>
        <span style="width:22px;height:22px;border-radius:999px;border:1.5px solid #4f46e5;display:inline-block"></span>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;background:#fff;border:1px solid #e7e7e2;border-radius:12px;padding:14px 16px;opacity:.55">
        <div><div style="font-weight:600">Limits &amp; continuity</div><div style="color:#8a8a80;font-size:13px">MATH 1225 · ●●●○○</div></div>
        <span style="color:#15803d;font-size:18px">✓</span>
      </div>
    </div>
  </main>
</div>
```

---

## 9. macOS-native notes (seeds a separate Mac plan)

The web redesign should plant these hooks **now** so the desktop polish is trivial:

- **Drag region:** the sidebar brand strip gets `.app-region-drag` →
  `{ -webkit-app-region: drag }`; interactive children set `-webkit-app-region: no-drag`.
- **Traffic-light inset:** reserve top-left padding in the sidebar (a
  `--titlebar-inset` var, 0 on web) so nothing sits under macOS traffic lights.
- **`color-scheme` + `theme-color` metas** in `index.html` so the OS renders form
  controls / title bar chrome correctly per theme.

The follow-up **`docs/superpowers/specs/2026-07-07-macos-native-polish.md`** (authored
after the web work) will cover, in `desktop/main.js`:
`titleBarStyle: 'hiddenInset'`, `trafficLightPosition`, optional `vibrancy:'sidebar'`
+ `visualEffectState`, `backgroundColor` per theme, and `nativeTheme` syncing to the
web `data-theme`. ~1 day of work, no web changes required by then.

---

## 10. Accessibility checklist (enforced by QA each phase)

- Text contrast ≥ **4.5:1** (body) / **3:1** (large) in **both** themes — verify the
  token pairs, especially `--text-2/3` on `--surface` and `--accent-fg` on `--accent`.
- **Focus-visible** ring (`--ring`) on every interactive element; never `outline:none`
  without a replacement.
- Icon-only buttons (theme toggle, reorder/remove, calendar cells, sidebar-collapsed)
  have `aria-label`.
- Sidebar is a `<nav>` with a labelled list; active item `aria-current="page"`.
- Calendar remains keyboard-operable; drawer traps focus + closes on Esc.
- Respect `prefers-reduced-motion` (no shimmer/slide/scale).
- Hit targets ≥ 32px; don't rely on color alone (done also shows a ✓, urgent shows text).

---

## 11. Phased implementation plan (task list)

**One shared `index.css` ⇒ phases are SEQUENTIAL** (parallel edits would collide).
Each phase is one **team**: developer → (code-review ∥ QA) → fix loop → orchestrator
review. QA runs `npm test` + `vite build` (frontend) and, for Phase 3, `npm test`
(backend), plus a manual pass of the changed screens in both themes.

> **Note (post-Phase-1 orchestrator ruling):** color tokenisation landed *globally*
> in Phase 1 (every selector already consumes tokens), so Phases 4–5 are
> **structure / layout / interaction** restyles — spacing, new components, states,
> the segmented control, the circular complete button, calendar polish — **not**
> recoloring, which is done. `--text-3` was darkened (§4) to meet AA. Two interactive
> borderline pairs remain tracked for their restyle phase: `--danger` text on
> `--danger-tint` (`.btn-delete:hover` → use `--danger-fg` in Phase 5) and dark
> `--accent` used as *text* (links / calendar "today" badge → use a lighter accent
> for text in dark mode, Phase 4).

| Phase | Title | Scope | Depends on |
|---|---|---|---|
| **1** | Design-token foundation | Token blocks (§4) at top of `index.css`; restyle base elements (body, headings, `.screen`, `.subtitle`, inputs, `.btn-primary`, `.toggle`, cards, links, scrollbars, focus, reduced-motion); `index.html` metas + pre-paint theme script. **No layout/markup changes** — existing screens should already look refreshed in light+dark. | — |
| **2** | App shell + Sidebar + theme | `.app-shell`/`.app-main`; new `Sidebar.jsx` (replaces `Nav.jsx`); `lib/theme.js` + toggle; responsive rail/drawer; mac drag hooks; `App.jsx` routing + new `DASHBOARD` view (placeholder body OK). | 1 |
| **3** | Today dashboard | `Dashboard.jsx`, `ProgressRing.jsx`, stat tiles, per-course progress, upcoming; **backend `GET /courses/:id`** (+ tests + `API.md`) for assessment dates; wire as default landing. | 2 |
| **4** | Schedule + Calendar | Restyle `ScheduleView` + `CalendarView` to tokens; `.segmented`; task cards; calendar cell states; empty/loading states. | 1 (2 for shell) |
| **5** | Courses + Settings + wizard | Restyle `CoursesView` (grid + progress), `Settings` (+ theme row), `CourseCreation`, `ConceptReview`, `SupplementUpload`, `SetupChat`, `RescheduleModal`. | 1–2 |
| **6** | Polish / a11y / responsive | Skeletons, empty states, focus/keyboard audit, contrast checks both themes, breakpoints (880/640), reduced-motion, cross-screen consistency; update `docs/FRONTEND.md` + `CLAUDE.md`. Full regression QA. | 3–5 |

**Definition of done (every phase):** `vitest run` + `vite build` green (backend
`jest` green for Phase 3); no console errors; changed screens verified in **light and
dark**; a11y checklist (§10) passes for touched surfaces; orchestrator sign-off.

**Mac-native polish** is authored as its own spec after Phase 6 and executed on top.
```
