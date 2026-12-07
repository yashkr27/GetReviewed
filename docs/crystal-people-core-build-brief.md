# Crystal People (Lite) — Core build brief

**Companion file** · `crystal-people-openapi.yaml` (API contract v0.1.0)

Build a single Next.js application for monthly reviews, with Supabase for Auth and Postgres. Seed one manager and 20 fictional employees. The first end-to-end milestone is a manager finding a pending employee, saving one review, and that employee seeing it on their next successful fetch.

This brief consolidates the verified v1.0 requirements and the agreed solution design. Use it for behavior and data rules. Use the companion OpenAPI file for the six HTTP operations and their request and response shapes. AI is a separate milestone. The final hiring submission requires one meaningful free-AI integration, a hosted demo, a GitHub link, and a short note on the AI choice and future improvements.

## Screens and behavior

| Screen | Build behavior |
| --- | --- |
| Sign-in | Accept a seeded email and password, show a clear error for invalid credentials, and route each user to their role’s dashboard. Both dashboards offer sign-out. |
| Manager queue | Default to the current Asia/Kolkata month. Provide previous months in the selector and keep them read-only. Show submitted and remaining counts from the full 20-person roster. Selecting the remaining count filters to Pending. All, Pending and Submitted filters preserve the headline counts. Sort pending first and alphabetically within each status. Current pending rows offer **Review**, submitted rows offer **View**, and earlier pending rows have no action. Reload the roster and counts together when the month changes. |
| Review form | Show the employee, month and the most recent earlier review’s three scores and full feedback, or a no-prior-review message. Start scores unselected. Show a 500-character feedback counter and prompt the manager to describe what they observed and what to keep doing or change. |
| After submission | Show the saved review as read-only and refresh the queue. **Review next** opens the first pending employee in current roster order. Show completion when all 20 are submitted. |
| Employee dashboard | Show the latest submitted month, all three scores and full feedback. If the current month is pending, say so and keep the latest submitted review visible. If history is empty, show a first-review state. Show the current and previous five calendar months on a fixed 1–5 trend chart with gaps for missing months. Keep all submitted reviews in a newest-first timeline, including the full feedback. The timeline provides the text equivalent of the chart. |

Score **Output Quality** (accuracy and completeness), **Attendance** (reliability against the agreed schedule), and **Teamwork** (communication and contribution to shared work). Use the same whole-number scale for each. **1** Far below expectations · **2** Below expectations · **3** Meets expectations · **4** Exceeds expectations · **5** Consistently exceeds expectations.

Keep loading, empty, error, saving and success states distinct. A failed load shows a retry action. At 360 px, support the full flow without horizontal page scrolling. Label the controls, show visible keyboard focus, and distinguish chart series and statuses with labels or markers as well as color.

## Data and permissions

| Table | Columns and rules |
| --- | --- |
| `public.profiles` | `id` UUID primary key linked to `auth.users.id`, `display_name`, `role` (`manager` or `employee`), and `manager_id` referencing a seeded manager’s profile for each employee. Demo users cannot change roles or assignments. |
| `public.reviews` | `employee_id` and authoring `manager_id` reference profiles. `review_month` is a date stored as the first day of the cycle. `output_quality`, `attendance` and `teamwork` are required integers from 1–5. `feedback` is required, contains a non-whitespace character, and is at most 500 characters. `submitted_at` is a database-generated timestamp. Enforce a unique (`employee_id`, `review_month`) key. |

Send months as `YYYY-MM` at the API boundary. Compute the current month server-side in Asia/Kolkata and apply the same time zone to the database write guard. A missing review row gives the roster its Pending status. The API returns submitted reviews from Supabase and keeps session-specific responses uncached.

- Verify the session and profile on protected routes. Use the signed-in user’s Supabase session for database access and enforce ownership in Supabase row-level security (RLS). An employee can read their own profile and reviews. The employee-facing history route derives the employee ID from the session.
- The manager can read their own profile and assigned employees and reviews. The database allows review inserts only by the authenticated manager for an assigned employee in the current cycle. Derive the manager ID from the session. Restrict inserts to review input fields and keep `submitted_at` database-generated.
- Deny protected reads and writes to signed-out users. Deny review writes to employees and review updates and deletes to demo users. Keep privileged credentials server-side for seeding. Follow the OpenAPI cookie, origin and sign-out behavior.

## Submission and retry

Validate scores and feedback in the form and on the server, with database constraints as the final guard. Disable Submit while saving. Return `201` only after persistence is confirmed. On a duplicate, return `409 REVIEW_ALREADY_SUBMITTED` with the saved row, including a retry after month rollover. The unique key keeps the first committed review. If a prior month has closed and no saved review exists, return `409 CYCLE_CLOSED`.

On a timeout or save failure, keep the entered values and let the manager retry the same employee and month. Reload the queue after a confirmed save or a duplicate response. For a failed load, show the error and retry action, then render counts or empty history only after a successful fetch.

## Build order and acceptance

1. **Demo setup and queue.** Add a reproducible migration and seed. Include 12 current submissions and eight pending employees, prior history, a missing month, and an employee with no history. Check sign-in, role routing, month switching, view-only prior cycles and the pending filter.
2. **Submit a review.** From a pending row, submit three valid scores and feedback. Refresh and verify one database row and progress of 13 of 20. Verify malformed scores, whitespace-only and over-limit feedback, simultaneous submissions, and recovery after a failed save or a lost response.
3. **Read the review privately.** Sign in as the reviewed employee and confirm matching scores and feedback in latest and history. Check the pending and first-review states and a missing-month chart gap. Verify that a different employee and a signed-out session cannot read that review, and an employee cannot submit.
4. **Verify the demo flow.** Complete sign-in, review and history at 360 px and by keyboard. Force a failed load and check that retry works. Document setup and demo sign-in in the README, then repeat the end-to-end flow in a fresh browser for the hosted release.
