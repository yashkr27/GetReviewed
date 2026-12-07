# Crystal People (Lite) — Software Requirements Specification

**Version:** 1.0 · **Scope:** Core dashboards and monthly review workflow  
**Basis:** Crystal Group hiring brief and the agreed dashboard scope. This document expands the Requirements section of the SDLC plan; it does not replace the plan or the layout and schema draft.

## 1. Purpose and scope

Give one manager a reliable way to complete monthly check-ins for 20 employees, and give each employee a private, readable record of their scores and feedback. The main flow is: **find a pending employee → submit a review → employee sees it in their own history**.

- **Manager:** See review progress for the selected cycle, review team members, and read previously submitted reviews.
- **Employee:** Read only their own submitted reviews and score trends. Employees cannot submit or modify reviews.
- **Demo:** One manager and 20 employee accounts, with synthetic data only. The brief allows hardcoded demo sign-in. The application must still enforce role and record access on the server.
- **Stack and delivery:** Next.js (React), Supabase, and a hosted demo. Final submission includes the hosted link, repository link, and the brief's short technical note.
- **Deferred to a separate phase:** A meaningful integration with a free AI API remains a final assignment requirement. It is not a dependency for this dashboard milestone. No AI controls or placeholder cards in this phase.

## 2. Rules for a monthly review

These are product decisions for the prototype, not additional requirements stated by Crystal Group.

| ID | Rule |
|---|---|
| BR-01 | Treat a cycle as a calendar month in Asia/Kolkata (IST). The manager lands on the current cycle; previous cycles are view-only. Future cycles are not selectable. |
| BR-02 | One submitted review per employee per cycle. A review contains the employee, review month, three separate integer scores, a written comment, and a submission timestamp. The review month and submission timestamp are different fields. |
| BR-03 | Each dimension uses a 1–5 scale: 1 = Far below expectations, 2 = Below expectations, 3 = Meets expectations, 4 = Exceeds expectations, 5 = Consistently exceeds expectations. Explain each dimension in plain language: Output Quality = accuracy and completeness of work; Attendance = reliability against the agreed schedule; Teamwork = communication and contribution to shared work. Do not prefill scores. |
| BR-04 | Feedback must contain non-whitespace text, up to 500 characters. A submitted review becomes visible to the employee immediately on the next successful fetch. Submitted reviews are read-only in this version. |
| BR-05 | Pending means no submitted review exists for that employee in the selected cycle. Pending is not a zero score. The progress denominator is the 20 eligible employees, never the number of filtered rows. |

## 3. Functional requirements

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-01 | Demo sign-in and sign-out | A valid demo account lands on its role's dashboard. Invalid sign-in gets a clear error. Signed-out users cannot read review data; signing out ends their session. |
| FR-02 | Manager cycle and progress | On opening the dashboard, the current month is selected. If 12 of 20 reviews are submitted, show “12 of 20 submitted” and “8 remaining”. Selecting “8 remaining” shows pending employees. Switching month updates the roster and counts together. |
| FR-03 | Manager roster | Show employee name, status and next action. Default to Pending before Submitted, then alphabetical within each group. All / Pending / Submitted filters work without changing the headline total. Use **Review** for current pending entries and **View** for submitted entries. Past pending entries have no write action. |
| FR-04 | Review form and context | The manager sees the employee name and review month, three labeled 1–5 controls, a comment field with a character count, and the most recent earlier submitted scores and comment if they exist. When no prior review exists, say so. Provide a plain-language prompt asking what was observed and what to keep doing or change. |
| FR-05 | Validate and submit | All three integer scores and a valid comment are required on the server as well as in the form. A valid submission creates exactly one Supabase row. Disable repeated clicks while saving; enforce uniqueness in the database. If a duplicate is detected after a retry, surface the existing review rather than replacing it. |
| FR-06 | Confirm save and continue | Only report success after persistence is confirmed. The roster row becomes Submitted, the queue count updates, and **Review next** opens the next pending current-cycle employee when one exists. On failure, keep the entered values and give a clear retry path. If none remain, show completion. |
| FR-07 | Employee latest review | Show the latest submitted review month, three labeled scores, and full feedback. If the current month is pending, say that it has not been published yet and keep the last review visible. If no reviews exist, show a first-review state, not zeroes. |
| FR-08 | Employee history and trend | Show submitted reviews newest first, including month, three scores and full comment. Plot the three dimensions for the six most recent calendar months, including the current cycle, on a fixed 1–5 scale; missing months are gaps, not interpolated scores. Older reviews remain in the timeline. Include readable labels and an equivalent text view through review history. |
| FR-09 | Role and record isolation | The server verifies the role and record on every protected read or write. Employees can retrieve only their own reviews and cannot write; the manager can access the seeded team. Changing an employee identifier does not return anyone else's data. |

## 4. Quality requirements

| ID | Requirement | Verification |
|---|---|---|
| QR-01 | Responsive and keyboard usable | On a 360 px viewport, signing in, reviewing and reading feedback need no horizontal page scrolling. Visible focus, labeled fields and keyboard-operable score controls work without a mouse. Status and chart series are not distinguished by color alone. |
| QR-02 | Clear interface states | Loading, empty, error, saving and success states are distinct. A failed load does not render as “0 submitted” or “no reviews”. Error messages explain what the user can do next. |
| QR-03 | Privacy and secrets | Seed only fictional profiles and feedback. Keep privileged Supabase credentials server-side; neither the browser bundle nor the repository contains secrets. Do not expose a direct database path that bypasses role restrictions. |
| QR-04 | Repeatable demo | Supply a reproducible Supabase migration and synthetic seed data with pending and submitted current-cycle examples, prior history, a missing month, and at least one employee with no history. Document the hosted URL, setup and demo sign-in steps in the README. |

## 5. Release acceptance checks

| Test | Scenario and pass condition | Traces to |
|---|---|---|
| AT-01 | Sign in as manager, switch cycles, and use the queue filter. Counts match the seeded records; prior cycles cannot be changed. | FR-01–03, BR-01, BR-05 |
| AT-02 | Submit a pending employee's review with three valid scores and feedback. Refresh the manager dashboard, then sign in as that employee and refresh. One row exists, the count has changed by one, and the review appears in the latest view and history. | FR-04–08 |
| AT-03 | Try missing, out-of-range or fractional scores, a blank comment, and repeated submissions for one employee/month. Invalid input does not save and duplicates do not create or overwrite a review. | FR-05, BR-02–04 |
| AT-04 | Force a save or load failure in the test environment. Show a retryable error, preserve form entries on save failure, and do not claim success or display false counts. | FR-06, QR-02 |
| AT-05 | As an employee, verify their own record is accessible, another employee's record is not, and a manager-only write is denied. Sign out and verify protected data is no longer accessible. | FR-01, FR-09, QR-03 |
| AT-06 | Inspect an employee with a missing month and one with no history. Verify gaps and empty states, and complete a review on mobile and via keyboard. | FR-07–08, QR-01–02 |
| AT-07 | Open the deployed app in a fresh browser session and complete AT-02 using the README instructions. | QR-04 |

## 6. Out of scope for the dashboard milestone

Team averages, score distributions, manager roster trend arrows, employee rankings, weighted scores, notifications, peer feedback, goals, calibration, admin tools, production identity integration, and persistent drafts. AI is deferred, not removed from final submission.

**Build order:** Demo sign-in and manager roster → review submission → employee latest review and history → trend and accessibility → hosted end-to-end checks.

