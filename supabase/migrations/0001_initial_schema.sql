-- Crystal People (Lite) — Initial Schema & Row-Level Security
-- Authoritative schema aligned with crystal-people-openapi.yaml & crystal-people-core-build-brief.md

create extension if not exists pgcrypto;

-- 1. Profiles (1 manager + 20 employees linked to auth.users)
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (btrim(display_name) <> ''),
  role text not null check (role in ('manager', 'employee')),
  manager_id uuid null references public.profiles(id),
  created_at timestamptz not null default now(),
  constraint profiles_role_manager_check check (
    (role = 'manager' and manager_id is null)
    or (role = 'employee' and manager_id is not null and manager_id <> id)
  )
);

create index profiles_manager_id_idx
  on public.profiles (manager_id)
  where manager_id is not null;

-- 2. Reviews (one submitted review per employee per calendar month in Asia/Kolkata)
create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.profiles(id),
  manager_id uuid not null references public.profiles(id),
  review_month date not null check (review_month = date_trunc('month', review_month)::date),
  output_quality smallint not null check (output_quality between 1 and 5),
  attendance smallint not null check (attendance between 1 and 5),
  teamwork smallint not null check (teamwork between 1 and 5),
  feedback text not null check (char_length(feedback) between 1 and 500 and feedback ~ '\S'),
  submitted_at timestamptz not null default now(),
  constraint reviews_employee_month_unique unique (employee_id, review_month)
);

create index reviews_employee_month_idx
  on public.reviews (employee_id, review_month desc);

create index reviews_manager_month_idx
  on public.reviews (manager_id, review_month desc);

-- 3. Server-enforced timestamp & ID trigger
create or replace function public.enforce_review_server_fields()
returns trigger
language plpgsql
as $$
begin
  new.id := gen_random_uuid();
  new.submitted_at := now();
  return new;
end;
$$;

create trigger reviews_enforce_server_fields
  before insert on public.reviews
  for each row
  execute function public.enforce_review_server_fields();

-- 4. Least-privilege table grants & Row-Level Security
alter table public.profiles enable row level security;
alter table public.reviews enable row level security;

revoke all on public.profiles from anon, authenticated;
revoke all on public.reviews from anon, authenticated;

grant select on public.profiles to authenticated;
grant select on public.reviews to authenticated;
grant insert (
  employee_id,
  manager_id,
  review_month,
  output_quality,
  attendance,
  teamwork,
  feedback
) on public.reviews to authenticated;

create policy profiles_select_self_or_team
  on public.profiles
  for select
  to authenticated
  using (
    id = auth.uid()
    or manager_id = auth.uid()
  );

create policy reviews_select_owner_or_manager
  on public.reviews
  for select
  to authenticated
  using (
    employee_id = auth.uid()
    or exists (
      select 1
      from public.profiles p
      where p.id = reviews.employee_id
        and p.manager_id = auth.uid()
    )
  );

create policy reviews_insert_manager_current_cycle
  on public.reviews
  for insert
  to authenticated
  with check (
    manager_id = auth.uid()
    and exists (
      select 1
      from public.profiles m
      where m.id = auth.uid()
        and m.role = 'manager'
    )
    and exists (
      select 1
      from public.profiles e
      where e.id = reviews.employee_id
        and e.role = 'employee'
        and e.manager_id = auth.uid()
    )
    and review_month = date_trunc('month', (now() at time zone 'Asia/Kolkata'))::date
  );
