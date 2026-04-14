# DECISIONS.md — StudyOS

Load this file when unsure about an architectural choice or being asked to change the stack.

These decisions are final. Do not suggest alternatives unless explicitly told to reconsider.

---

## Locked decisions

**ORM is SQLAlchemy (async).**
Do not suggest Prisma, Tortoise ORM, Peewee, or raw psycopg2 calls.

**Auth is Supabase with Google OAuth only.**
Do not suggest NextAuth, Auth.js, Clerk, Firebase Auth, or custom JWT rolling.

**UI is shadcn/ui + Tailwind.**
Do not install Chakra UI, MUI, Mantine, Radix directly, Ant Design, or any other component library.

**All Claude API calls live in `backend/services/claude.py`.**
No other file imports `anthropic`. If a new AI feature is needed, add a function to `claude.py` and call it from the relevant service.

**Redis is for caching only.**
Do not use Redis as a task queue, pub/sub broker, or session store. Sessions are handled by Supabase. Background jobs run via a simple Railway cron — no Celery, no RQ, no BullMQ.

**Migrations are raw SQL files.**
Do not use Alembic, Flyway, or any migration framework. Files go in `backend/db/migrations/`, numbered sequentially.

**Frontend and backend are separate apps.**
Do not merge them into a single Next.js app with API routes. The FastAPI backend is intentional — it demonstrates Python backend skills independently and mirrors real internship codebases.

**No ORMs on the frontend.**
Data fetching is done via the `lib/api.ts` wrapper calling the FastAPI backend. Do not add tRPC, React Query (unless explicitly requested), SWR, or Apollo.

---

## Why these choices were made

- **FastAPI over Node** — Python gives native access to pypdf and the Anthropic SDK. Pydantic models make the API self-documenting and look good in code review.
- **Supabase over custom auth** — Google SSO in one afternoon. Handles token refresh and integrates directly with PostgreSQL. Not worth building from scratch for an open source portfolio project; contributors just create a free Supabase project and plug in the keys.
- **Railway over AWS/GCP** — appropriate complexity for a solo open source project. PostgreSQL + Redis + FastAPI on one platform, free tier is sufficient, and contributors can spin up their own instance in minutes. Still a real production deployment worth mentioning in an interview.
- **Raw SQL migrations** — simpler to understand, easier to show in an interview, no framework abstraction to explain.
- **shadcn/ui** — components are copied into the repo (not a black-box dependency), which means they can be customized and show up in the codebase. Looks intentional on a portfolio.