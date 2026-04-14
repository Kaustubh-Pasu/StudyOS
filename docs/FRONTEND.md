# FRONTEND.md — StudyOS

Load this file when writing React components, pages, or anything inside `frontend/`.

---

## Rules

- TypeScript everywhere. No `any` types.
- Tailwind only for styling. No inline styles, no CSS modules.
- Use `shadcn/ui` for all UI elements. Do not install other component libraries.
- All backend calls go through `lib/api.ts`. Never call `fetch()` directly in a component.
- Auth state always comes from `lib/supabase.ts`. Never store the user in React state manually.
- Use server components by default. Add `"use client"` only when interactivity requires it.

---

## Pages

```
app/(auth)/login/page.tsx          — Google OAuth sign-in
app/dashboard/page.tsx             — course cards, today's summary
app/courses/[id]/page.tsx          — topics, deadlines, plan for one course
app/today/page.tsx                 — focused daily view across all courses
app/grades/page.tsx                — grade tracker across all courses
```

All pages inside `app/` (except `(auth)/`) are protected. Redirect to `/login` if no session.

---

## Auth pattern

```typescript
// Server component — check session server-side
import { createServerClient } from '@/lib/supabase'
import { redirect } from 'next/navigation'

export default async function DashboardPage() {
  const supabase = createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  // ...
}

// Client component — get session client-side
"use client"
import { createBrowserClient } from '@/lib/supabase'

const supabase = createBrowserClient()
const { data: { user } } = await supabase.auth.getUser()
```

`lib/supabase.ts` exports both `createServerClient()` and `createBrowserClient()`. Use the correct one based on context.

---

## API call pattern

All backend calls go through `lib/api.ts`. This file exports a typed `api` object.

```typescript
// lib/api.ts — shape of the api object
export const api = {
  courses: {
    list: () => get<Course[]>('/courses'),
    create: (body: CreateCourseBody) => post<Course>('/courses', body),
    delete: (id: string) => del(`/courses/${id}`),
    upload: (id: string, file: File) => uploadPdf(`/courses/${id}/upload`, file),
  },
  plan: {
    today: () => get<StudyDay[]>('/plan/today'),
    week: () => get<StudyDay[]>('/plan/week'),
    update: (id: string, body: UpdatePlanBody) => patch(`/plan/${id}`, body),
  },
  grades: {
    list: (courseId: string) => get<Grade[]>(`/grades/${courseId}`),
    create: (courseId: string, body: CreateGradeBody) => post<Grade>(`/grades/${courseId}`, body),
    summary: (courseId: string) => get<GradeSummary>(`/grades/${courseId}/summary`),
  },
  digest: {
    preview: () => get<{ text: string }>('/digest/preview'),
  }
}
```

The internal `get`, `post`, `patch`, `del`, `uploadPdf` helpers in `lib/api.ts` handle attaching the auth token, setting the base URL from `NEXT_PUBLIC_API_URL`, and throwing typed errors.

---

## Component structure

```typescript
// Server component (default)
export default async function CoursePage({ params }: { params: { id: string } }) {
  const topics = await api.courses.topics(params.id)
  return <TopicList topics={topics} />
}

// Client component (interactivity only)
"use client"
export function MarkDoneButton({ studyDayId }: { studyDayId: string }) {
  const [done, setDone] = useState(false)
  const handleClick = async () => {
    await api.plan.update(studyDayId, { completed: true })
    setDone(true)
  }
  return <Button onClick={handleClick}>{done ? 'Done' : 'Mark done'}</Button>
}
```

---

## shadcn/ui components in use

Install these via `npx shadcn-ui@latest add <name>`. Do not install others.

- `button`, `card`, `badge` — core UI
- `dialog` — modals (upload syllabus, add grade)
- `form`, `input`, `label`, `select` — all forms
- `progress` — grade progress bars
- `skeleton` — loading states
- `toast` — success/error notifications
- `calendar`, `popover` — date pickers for reschedule

---

## Loading and error states

Every data-fetching page needs:

1. A `loading.tsx` next to the `page.tsx` (Next.js Suspense boundary) using `<Skeleton>` components.
2. An `error.tsx` next to the `page.tsx` with a simple "Something went wrong" message and a retry button.
3. An empty state in the component itself for when data is an empty array (e.g. no courses added yet).

---

## Types

Define shared types in `frontend/lib/types.ts`. Import from there — do not redefine types inline.

```typescript
export type Course = {
  id: string
  name: string
  semester: string
  color: string
  topic_count: number
  created_at: string
}

export type StudyDay = {
  id: string
  date: string
  completed: boolean
  skipped: boolean
  topic: { id: string; name: string }
  course: { id: string; name: string; color: string }
}

export type Grade = {
  id: string
  assignment: string
  score: number
  max_score: number
  weight: number
  submitted_at: string
}

export type GradeSummary = {
  weighted_average: number
  entries: Grade[]
}
```