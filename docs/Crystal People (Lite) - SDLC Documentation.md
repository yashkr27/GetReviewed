# Crystal People (Lite) - SDLC Documentation

Based on the Crystal Group hiring assignment PDF. Items marked **Proposed** are not yet approved.

## 1. Planning

**Goal:** a small internal tool for monthly performance check-ins for 20 employees.

**Deliverable:** a working, hosted prototype.

**Timeline:** about 3-4 days of engineering.

**Submission (3 items):**

1. Hosted tool link
2. GitHub link
3. Short note: why AI was used the way it was, and what would be improved with more time

**How it will be judged:** the end-to-end flow works, and the AI adds real value rather than decoration.

## 2. Requirements

### Functional requirements

| ID | Requirement |
| --- | --- |
| FR1 | Simple login with hardcoded users (no auth system needed) |
| FR2 | Two roles, Manager and Employee, each with its own dashboard |
| FR3 | Manager scores an employee 1-5 on Output Quality, Attendance and Teamwork |
| FR4 | Manager adds a written comment with each review |
| FR5 | Manager submits the review (monthly) |
| FR6 | Employee views personal score history and manager feedback in a timeline |
| FR7 | Supabase stores one row per monthly review: score, comment, employee, timestamp |
| FR8 | At least one meaningful use of a free AI API |

### Constraints

| ID | Constraint |
| --- | --- |
| C1 | Team size: 20 employees |
| C2 | Stack: React or Next.js, Supabase, any free AI API |
| C3 | Hosted online |

### Open points

- The PDF says one row holds "score". Three separate score columns is the safer reading (the manager scores three areas). Confirm in design.
- One review per employee per month is our reading of "monthly review". It is not stated outright.

## 3. Analysis

Workday, SAP SuccessFactors, Lattice, 15Five and Culture Amp were reviewed from general knowledge, not from live product screens. Treat the findings as an overview.

**Common pattern:** a clear status view, scores paired with comments, and trends over time.

**Borrowed ideas (candidates):**

- Pending/reviewed list for the month (Workday, 15Five)
- 1-5 scores with a written comment (all)
- Employee timeline with a small trend view (Lattice, Culture Amp)
- Team rating distribution chart (SAP, Workday), optional
- AI consistency check, a light version of calibration (SAP)
- AI trend summary (Culture Amp)

**Out of scope:** 9-box grid, weighted scoring, peer feedback, goals, surveys, real auth, notifications, admin panel.

## 4. Design (Proposed)

### 4.1 Architecture

- Next.js app (screens plus API routes) hosted on Vercel
- Supabase (database)
- Free AI API (Gemini or Groq), called only from API routes so the key never reaches the browser

### 4.2 Data (draft)

Table `reviews` (one row per employee per month):

| Column | Meaning |
| --- | --- |
| id | unique id |
| employee\_id | who was reviewed |
| month | review month |
| output\_quality | 1-5 |
| attendance | 1-5 |
| teamwork | 1-5 |
| comment | manager's written feedback |
| created\_at | timestamp |

Rule: only one review per employee per month. Seed data: 20 employees with 2-3 months of sample reviews.

### 4.3 Login

Hardcoded users: one manager and 20 employees. After login, each role is sent to its own dashboard.

### 4.4 Manager dashboard

1. Summary strip, for example "12 of 20 reviewed this month", with a progress bar
2. Team list with Pending/Reviewed badges, pending first, last average and a trend arrow
3. Review drawer: three 1-5 score pickers with a one-line meaning each, a comment box, previous months for context, and the AI check on submit
4. Optional: team score distribution chart

### 4.5 Employee dashboard

1. AI summary card
2. Latest review card (three scores and the comment)
3. Trend chart of the three areas
4. Timeline of past reviews, newest first

### 4.6 AI features

**A. Consistency check and rewrite (main).** On submit, simple rules run first (for example all 5s with negative words, all 1-2s with only praise, a very short comment). The AI then checks whether the comment supports the scores and returns structured output: consistent yes/no, the issues, and a more specific rewrite. The manager can accept, edit or submit as is.

**B. Trend summary and improvement actions (bonus).** One AI call over the last 3 months returns a plain-English summary and 1-2 concrete improvement actions, with extra attention for low scorers. Shown on the employee dashboard.

**Why these:** both sit inside the real workflow, so they are not decoration. They cover four of the assignment's listed ideas. An AI chat for HR questions is skipped, because the Pending list already answers "who hasn't been reviewed".

## 5. Development Plan (Proposed)

| Day | Work |
| --- | --- |
| 1 | Supabase table and seed data, login and routing, manager team list |
| 2 | Review form, employee dashboard and timeline |
| 3 | AI features A and B, polish, deploy |
| 4 (buffer) | Distribution chart, testing fixes, README and short note |

## 6. Testing

| Test | Expected result |
| --- | --- |
| Log in as manager | Manager dashboard opens |
| Log in as employee | Employee dashboard opens, showing only their own data |
| Submit a review | Row appears in Supabase with three scores, comment and timestamp |
| Submit a second review for the same employee and month | Blocked or clearly handled |
| Employee opens dashboard after a review | New review appears in the timeline |
| All 5s with a negative comment | Warning and suggested rewrite appear |
| AI service fails or is slow | Review can still be submitted, with a friendly message |
| Open on a phone | Layout stays usable |

## 7. Deployment

- Host the app on Vercel and connect Supabase
- Store the AI key and Supabase keys as environment variables
- Check the live link end to end before submitting
- Push code to GitHub with a README

## 8. Maintenance and Future Improvements

(Material for the short note.)

- Real authentication and role permissions
- Calibration across managers
- Tracking how often managers accept the AI suggestions
- Monthly reminders for pending reviews
- Self-review and peer input

## 9. Decisions Status

| Item | Status |
| --- | --- |
| Requirements (section 2) | Fixed by the PDF |
| Stack: Next.js, Supabase, Vercel | Proposed |
| AI provider (Gemini or Groq) | Not chosen |
| AI features A and B | Proposed, awaiting approval |
| Dashboard layout | Proposed, awaiting approval |
| Database schema | Draft, awaiting approval |
