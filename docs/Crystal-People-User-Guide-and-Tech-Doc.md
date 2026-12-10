# Crystal People (Lite) — User Guide & Technical Reference

**Crystal People (Lite)** is a monthly performance check-in workspace built for one manager and a 20-person team on `Asia/Kolkata` (IST) review cycles. It combines a fast review queue for managers, a private score-and-feedback portal for employees, and **Jarvis**, a movable voice-and-text AI assistant powered by Gemini.

---

## Part 1 · User Guide (Feature-by-Feature)

### 1. Signing In & Switching Roles (`/sign-in`)

Opening `/` automatically redirects you to `/sign-in` when signed out, or straight to your role's dashboard when signed in.

- **One-click demo presets:** Click **Try Manager demo** (Ananya Verma) or **Try Employee demo** (Priya Nair) to autofill both email and password and focus **Sign in**. Expand **More employee states** to test **Aditi Rao** (current month published) or **Rohan Das** (first-review empty state).
- **Password visibility & error recovery:** Use **Show / Hide** to check typed input. Invalid credentials highlight the fields and let you re-enter immediately.
- **Signing out:** Click **Sign out** in the top-right header. Protected pages are served with `no-store`, so browser Back will not re-expose private review data.

| Demo Persona | Email | Best For Testing |
|---|---|---|
| **Ananya Verma** (Manager) | `manager@crystalpeople.demo` | Monthly queue, submitting/editing reviews, Jarvis actions |
| **Priya Nair** (Employee) | `priya.nair@crystalpeople.demo` | Pending current month, missing October gap, trend chart |
| **Aditi Rao** (Employee) | `aditi.rao@crystalpeople.demo` | Published current month, feedback-grounded Jarvis coaching |
| **Rohan Das** (Employee) | `rohan.das@crystalpeople.demo` | Zero-history empty state and general coaching |

---

### 2. Manager Workspace (`/manager`)

Designed for completing a full team's monthly check-ins in one focused split-screen view (queue on the left, review form on the right).

- **Track progress & filter the queue:** The current IST month opens by default with a compact summary (e.g., `12 of 20 submitted · 8 remaining`). Click **8 remaining** or switch between **All**, **Pending**, and **Submitted** without changing headline totals.
- **Last-modified sorting:** Whenever you submit or edit a review (manually or via Jarvis), that employee automatically moves to the top of the list so your latest change is immediately visible.
- **Submit a pending review:** Click **Review** on any pending team member. Rate **Output Quality**, **Attendance**, and **Teamwork** independently (`1 = Far below expectations` to `5 = Consistently exceeds expectations`), write up to 500 characters of feedback, and click **Submit review**. Use **Review next** to jump straight to the next pending person.
- **Exact previous-month context:** Every open review panel displays the exact immediately preceding calendar month's scores and feedback—or explicitly states `"No feedback in <Month Year>."` when none existed.
- **Edit current-cycle reviews:** Submitted reviews in the current month expose **Edit review** → **Save changes** or **Cancel** (canceling restores the published version untouched).
- **View past cycles (read-only):** Switch the **Cycle** selector to any earlier month to browse published reviews only. Past cycles hide pending tabs and cannot be edited.

---

### 3. Employee Dashboard (`/employee`)

A private, read-only record of your own published scores and feedback. You will never see colleagues' data or rankings.

- **Latest check-in card:** Displays your most recent published month, three separate `1–5` scores with plain-language labels, and your manager's complete comment. If the current month is still pending, a clear notice tells you while keeping your latest published review visible.
- **6-month grouped bar chart:** Compares **Output Quality** (navy), **Attendance** (yellow), and **Teamwork** (teal) on a fixed `0–5` scale across the current and five prior months. Missing or pending months show an empty `—` marker at baseline (never interpolated or averaged as zero), backed by an accessible exact-scores table underneath.
- **Full review timeline:** Lists every published monthly review newest first below the latest card.

---

### 4. Using Jarvis (Voice & Chat AI Assistant)

**Jarvis** lives in a small circular **pencil-art robot** button at the bottom-right of both dashboards.

- **First-visit guide & moving Jarvis anywhere:** On your first visit, Jarvis gently pulses to get your attention and displays a short **Meet Jarvis** card with starter examples. **Drag the robot anywhere on screen** (such as top-left) with mouse, touch, or `Shift + Arrow` keys—it stays pinned while you scroll, and the chat window automatically opens inward without clipping. Click **Reset** in the chat header to snap it back to bottom-right.
- **Typing or hands-free voice input:** Type a request or tap the **Mic icon** on the right side of the typing bar. Live equalizer bars react to your voice; **pause for 3.5 seconds when finished** and Jarvis automatically stops listening, converts your speech to text, and places the transcript into the bar ready to send. (You can also tap Stop early.)

**High-value ways Managers can use Jarvis:**
- **Navigate & inspect:** *"Open the July review cycle"*, *"Show me the cycle dropdown"*, *"Who's left?"*, *"Show submitted"*, *"Review next"*, *"Open Priya's November review"*.
- **Edit or bump scores end-to-end:** *"Bump up Karan's Teamwork to 5"*, *"Bump down Aarav's Attendance"*, *"Update Aditi's feedback to 'Led sprint handoffs cleanly.'"* — Jarvis validates and **saves the update directly**, refreshing the queue and moving that employee to #1.
- **Add a complete review:** *"Add a review for Ishita: Output Quality 4, Attendance 5, Teamwork 4, feedback 'Strong Q4 execution.'"* — submits immediately. If any score or comment is missing, Jarvis fills what you gave in the form and asks for the remaining fields so you can complete it by voice or text.

**High-value ways Employees can use Jarvis:**
- **Check scores & feedback:** *"Read my latest feedback"*, *"Read my December feedback"*, *"What was my team score last month?"*, *"Read it aloud"* (starts browser speech playback only when you click **Read aloud**).
- **Navigate & get coaching:** *"Open my August review"*, *"Show my Teamwork trend"*, *"How can I improve my Teamwork?"* — Jarvis cites your manager's recorded month/feedback separately from its own suggestions (and labels general coaching clearly when no feedback exists yet).

**Built-in guardrails:** Employees cannot inspect colleagues or edit scores; past cycles remain strictly read-only; ambiguous names or out-of-range scores trigger a quick clarifying choice; and signing out is always manual via the **Sign out** button.

---

## Part 2 · Technical Reference

### 5. Architecture & Stack

| Layer | Technology | Key Paths |
|---|---|---|
| **Web App & API** | Next.js 15 (App Router), React 19, TypeScript | `src/app/`, `src/components/`, `src/lib/` |
| **Auth & Database** | Supabase Auth + Postgres with Row-Level Security (RLS) | `supabase/migrations/0001_*.sql`, `0002_*.sql` |
| **AI Provider** | `@google/genai` v3.8 (`interactions.create`, `store: false`) | `src/lib/ai/config.ts`, `provider.ts`, `assistant-engine.ts` |
| **Default Model** | `gemini-3.5-flash-lite` (`thinking_level: "minimal"`) | Configurable via optional `GEMINI_MODEL` |
| **Voice Pipeline** | Browser 16 kHz mono PCM WAV + 3.5s silence VAD & trimmer | `src/lib/ai/audio-recorder.ts`, `src/app/api/ai/transcribe/` |
| **Tests & Contract** | Vitest (10 suites, 61 unit tests) + OpenAPI 3.0.3 | `tests/unit/`, `docs/crystal-people-openapi.yaml` |

---

### 6. Local Setup & Environment Variables

1. **Install dependencies:** `npm install`
2. **Configure `.env.local`** (copy from `.env.example` — never commit `.env.local`):

| Variable | Required | Scope | Purpose |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Public | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | Public | Supabase publishable anon key (RLS-enforced) |
| `SUPABASE_SERVICE_ROLE_KEY` | Seed only | Server | Used only by `npm run db:seed`; never used by runtime APIs |
| `DEMO_USER_PASSWORD` | Yes | Server | Password seeded for demo accounts and Sign-in preset autofill |
| `GEMINI_API_KEY` | Yes (for Jarvis) | Server | **Single key** from Google AI Studio (imported GCP project) powering all AI routes |
| `GEMINI_MODEL` | Optional | Server | Override default `gemini-3.5-flash-lite` (same for `GEMINI_TRANSCRIBE_MODEL`) |

3. **Apply SQL migrations & seed:** Run `supabase/migrations/0001_initial_schema.sql` and `0002_allow_current_cycle_review_edits.sql` in the Supabase SQL Editor, then run `npm run db:seed` (creates 1 manager, 20 employees, and 115 realistic reviews across 7 months).
4. **Run locally:** `npm run dev` (restart after changing `.env.local`). Verify with `npm run typecheck` and `npm test`.

---

### 7. API Endpoints & Security Model

All routes enforce same-origin checks (`verifyPostOrigin`), `Cache-Control: no-store`, and server-derived roles via verified `HttpOnly` `SameSite=Lax` cookies (`crystal_session` / `crystal_refresh`). Full schemas live in `docs/crystal-people-openapi.yaml`.

| Endpoint | Method | Role | Behavior |
|---|---|---|---|
| `/api/auth/sign-in`, `/api/auth/sign-out` | `POST` | Public | Verifies Supabase credentials, sets/clears `HttpOnly` cookies |
| `/api/manager/dashboard?month=YYYY-MM` | `GET` | Manager | Returns cycle counts, available months, and last-modified sorted roster |
| `/api/manager/employees/{id}/reviews/{month}` | `GET` / `POST` / `PUT` | Manager | Reads review + exact prior month; submits or edits current-cycle reviews |
| `/api/employee/reviews` | `GET` | Employee | Returns caller's own published reviews newest first |
| `/api/ai/transcribe` | `POST` | Signed-in | Validates MIME & 5 MB cap, transcribes WAV/audio via Gemini (`store: false`, no tools) |
| `/api/ai/assistant` | `POST` | Signed-in | Role-scoped intent extraction, app-enforced authorization, RLS reads/writes, returns `answer`, `navigate`, `draft_update`, `review_saved`, or `clarification` |

**Key security & privacy guarantees:**
- **Zero privilege escalation:** Runtime API routes and Jarvis always query Supabase with the caller's own JWT under Postgres RLS (`public.profiles` and `public.reviews`); `SUPABASE_SERVICE_ROLE_KEY` and `GEMINI_API_KEY` never enter browser bundles.
- **Session-bound Jarvis state:** Clarifications use HMAC-SHA256 expiring, single-use tokens tied strictly to `(userId, role)`—switching accounts or signing out invalidates pending context. In-flight UI actions check `viewRevision` / `draftRevision` so late responses never overwrite newer work.
- **Provider privacy:** Gemini requests use `store: false`, send only minimal authorized context, exclude secrets/audio/transcripts from server logs, and enforce a 20 req/min per-user rate limit plus 15s/25s timeouts.
