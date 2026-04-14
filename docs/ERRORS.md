# ERRORS.md — StudyOS

Load this file when hitting a bug. Check here before debugging from scratch.

Add new entries as you build — paste the error, the cause, and the fix.

---

## Format for new entries

```
### [short description]
**Error:** paste the exact error message or stack trace
**Cause:** what was actually wrong
**Fix:** what you did to fix it
```

---

## Known issues and fixes

### pypdf returns empty text on scanned PDFs
**Error:** `extract_text()` returns `""` or fewer than 100 characters  
**Cause:** PDF is image-based (scanned), not text-based. pypdf cannot read pixel content.  
**Fix:** Check length of extracted text before calling Claude. If under 100 chars, return `HTTP 400` with message: `"This PDF appears to be scanned. Please use a text-based PDF."`

---

### Supabase JWT expires mid-session (401 on backend)
**Error:** `401 Unauthorized` from FastAPI after the user has been logged in for a while  
**Cause:** Supabase JWTs expire after 1 hour. The frontend Supabase client auto-refreshes, but if the new token isn't sent with the next request, the backend rejects it.  
**Fix:** In `lib/api.ts`, always call `supabase.auth.getSession()` before each request to get the latest token. Do not cache the token in a variable.

---

### Railway backend slow on first request (~10s)
**Error:** Initial page load hangs for 5–10 seconds  
**Cause:** Railway free tier spins down inactive services. The first request after sleep wakes the container.  
**Fix:** Add a skeleton loading state on the frontend for all data-fetching pages. Optionally, add a `/health` ping on app load to wake the backend early.

---

### Claude returns JSON wrapped in markdown fences
**Error:** `json.JSONDecodeError` when parsing Claude's response  
**Cause:** Claude sometimes wraps JSON in ```json ... ``` even when told not to.  
**Fix:** Strip fences before parsing: `text.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()`  Add this to the `call_claude_json` helper in `services/claude.py`.

---

### CORS error on frontend API calls in development
**Error:** `Access to fetch blocked by CORS policy`  
**Cause:** FastAPI CORS middleware not configured for `localhost:3000`  
**Fix:** In `backend/main.py`:
```python
from fastapi.middleware.cors import CORSMiddleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.getenv("FRONTEND_URL"), "http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
```

---

<!-- Add new entries below this line as you build -->