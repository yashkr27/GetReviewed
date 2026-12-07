# Crystal People (Lite)

Proposed layout for both dashboards and the database schema, with sample data. The AI layer is left out for now.

**Crystal People** · ManagerDecember 2026

Reviewed this month

12 of 20

Output quality

3.9

+0.2 vs last month

Attendance

4.3

No change

Teamwork

3.7

−0.1 vs last month

## Team

Priya NairPending3.7 ▲

Rohan DasPending2.8 ▼

Meera IyerPending4.2 ▬

Aarav MehtaReviewed4.5 ▲

Diya SharmaReviewed3.3 ▬

Kabir SinghReviewed3.9 ▲

Pending people sort to the top. Click a row to open the review.

Score spread this month (1 to 5)

## Review for Priya Nair

Output quality

How good and complete was the work?

Attendance

Was the person reliable and on time?

Teamwork

How well did they work with others?

Comment

0 / 500

**Previous months**

November4 4 3

October3 4 3

**Crystal People** · Priya NairEmployee

## Latest review · November

4

Output quality

4

Attendance

3

Teamwork

> Delivered the onboarding report ahead of schedule and caught two data errors. Share updates with the team earlier so others can plan around them.

Overall average 3.7, up from 3.3 in October.

## Your trend

Output qualityAttendanceTeamwork

## Timeline

- November 2026

  443

  Delivered the onboarding report ahead of schedule and caught two data errors. Share updates with the team earlier so others can plan around them.
- October 2026

  343

  Steady month. Two tasks slipped by a few days. Ask for help sooner when blocked.
- September 2026

  342

  Good start and always on time. Join team discussions more often.

Newest first. Scores are Output quality, Attendance and Teamwork, in that order.

## employees (hardcoded login users)

| Column | Type | Notes |
| --- | --- | --- |
| `id`PK | text | for example `emp01` |
| `name` | text | required |
| `role` | text | `manager` or `employee` |
| `email` | text | unique, used as the login name |

1 manager and 20 employees. No passwords stored, because login is hardcoded in the app.

## reviews (one row per employee per month)

| Column | Type | Notes |
| --- | --- | --- |
| `id`PK | uuid | generated automatically |
| `employee_id`FK | text | points to `employees.id` |
| `month` | date | first day of the month, for example 2026-12-01 |
| `output_quality` | smallint | 1 to 5 |
| `attendance` | smallint | 1 to 5 |
| `teamwork` | smallint | 1 to 5 |
| `comment` | text | required |
| `created_at` | timestamptz | set automatically |

A unique rule on `employee_id` and `month` stops a second review in the same month.

**Relationship:** one employee has many reviews (`employees.id` to `reviews.employee_id`).

## SQL for the Supabase SQL editor

```
create table employees (
  id    text primary key,
  name  text not null,
  role  text not null check (role in ('manager', 'employee')),
  email text not null unique
);

create table reviews (
  id             uuid primary key default gen_random_uuid(),
  employee_id    text not null references employees(id),
  month          date not null,
  output_quality smallint not null check (output_quality between 1 and 5),
  attendance     smallint not null check (attendance between 1 and 5),
  teamwork       smallint not null check (teamwork between 1 and 5),
  comment        text not null,
  created_at     timestamptz not null default now(),
  unique (employee_id, month)
);

create index reviews_employee_month_idx on reviews (employee_id, month desc);
```