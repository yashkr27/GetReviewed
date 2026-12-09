-- Crystal People (Lite) — Allow Current-Cycle Review Edits by Assigned Manager
-- Run in Supabase SQL Editor after 0001_initial_schema.sql

-- 1. Grant column-restricted UPDATE on editable review content only
grant update (
  output_quality,
  attendance,
  teamwork,
  feedback
) on public.reviews to authenticated;

-- 2. Enforce immutable identity columns and refresh submitted_at on UPDATE
create or replace function public.enforce_review_update_fields()
returns trigger
language plpgsql
as $$
begin
  new.id := old.id;
  new.employee_id := old.employee_id;
  new.manager_id := old.manager_id;
  new.review_month := old.review_month;
  new.submitted_at := now();
  return new;
end;
$$;

drop trigger if exists reviews_enforce_update_fields on public.reviews;

create trigger reviews_enforce_update_fields
  before update on public.reviews
  for each row
  execute function public.enforce_review_update_fields();

-- 3. RLS UPDATE policy: only the authoring manager, for an assigned employee, in the current Asia/Kolkata month
drop policy if exists reviews_update_manager_current_cycle on public.reviews;

create policy reviews_update_manager_current_cycle
  on public.reviews
  for update
  to authenticated
  using (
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
  )
  with check (
    manager_id = auth.uid()
    and review_month = date_trunc('month', (now() at time zone 'Asia/Kolkata'))::date
  );
