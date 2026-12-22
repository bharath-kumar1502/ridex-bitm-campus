-- ============================================================
-- RIDEX (BITM Ballari) — Create public.parent_emails & Demo Emails
-- ============================================================

-- 1. Ensure parent_email on public.students and tracking columns on public.gate_passes exist
alter table public.students
  add column if not exists parent_email text not null default '';

update public.students
set parent_email = 'parent.' || lower(usn) || '@bitm-demo.edu.in'
where coalesce(trim(parent_email), '') = '';

alter table public.gate_passes
  add column if not exists email_alert_status text
    check (email_alert_status in ('SENT', 'SIMULATED', 'FAILED')),
  add column if not exists email_sent_at timestamptz;

-- 2. Dedicated public.parent_emails table (identity PK + indexed FK to public.students)
create table if not exists public.parent_emails (
  id bigint generated always as identity primary key,
  student_id text not null references public.students(id) on delete cascade,
  student_usn text not null,
  student_name text not null,
  parent_name text not null default '',
  parent_relation text not null default 'Parent',
  parent_email text not null check (position('@' in parent_email) > 1),
  is_demo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint parent_emails_student_id_key unique (student_id)
);

create index if not exists parent_emails_student_usn_upper_idx
  on public.parent_emails (upper(student_usn));

create index if not exists parent_emails_email_lower_idx
  on public.parent_emails (lower(parent_email));

-- 3. Row Level Security policies consistent with public.students
alter table public.parent_emails enable row level security;

drop policy if exists parent_emails_select on public.parent_emails;
drop policy if exists parent_emails_insert on public.parent_emails;
drop policy if exists parent_emails_update on public.parent_emails;
drop policy if exists parent_emails_delete on public.parent_emails;

create policy parent_emails_select on public.parent_emails
  for select to anon, authenticated using (true);

create policy parent_emails_insert on public.parent_emails
  for insert to anon, authenticated with check (true);

create policy parent_emails_update on public.parent_emails
  for update to anon, authenticated using (true) with check (true);

create policy parent_emails_delete on public.parent_emails
  for delete to anon, authenticated using (true);

-- 4. Seed demo parent emails for every existing student row
insert into public.parent_emails (
  student_id,
  student_usn,
  student_name,
  parent_name,
  parent_relation,
  parent_email,
  is_demo
)
select
  s.id,
  upper(s.usn),
  s.name,
  coalesce(nullif(trim(s.parent_name), ''), 'Parent of ' || s.name),
  coalesce(nullif(trim(s.parent_relation), ''), 'Parent'),
  case
    when coalesce(trim(s.parent_email), '') <> '' then lower(trim(s.parent_email))
    else 'parent.' || lower(s.usn) || '@bitm-demo.edu.in'
  end,
  (coalesce(trim(s.parent_email), '') = '' or lower(s.parent_email) like '%@bitm-demo.edu.in')
from public.students s
on conflict (student_id) do update
set
  student_usn = excluded.student_usn,
  student_name = excluded.student_name,
  parent_name = excluded.parent_name,
  parent_relation = excluded.parent_relation,
  parent_email = excluded.parent_email,
  is_demo = excluded.is_demo,
  updated_at = now();

-- 5. Keep public.parent_emails synced whenever students.parent_email changes
create or replace function public.sync_student_parent_email()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  resolved_email text;
begin
  resolved_email := case
    when coalesce(trim(new.parent_email), '') <> '' then lower(trim(new.parent_email))
    else 'parent.' || lower(new.usn) || '@bitm-demo.edu.in'
  end;

  insert into public.parent_emails (
    student_id,
    student_usn,
    student_name,
    parent_name,
    parent_relation,
    parent_email,
    is_demo,
    updated_at
  )
  values (
    new.id,
    upper(new.usn),
    new.name,
    coalesce(nullif(trim(new.parent_name), ''), 'Parent of ' || new.name),
    coalesce(nullif(trim(new.parent_relation), ''), 'Parent'),
    resolved_email,
    resolved_email like '%@bitm-demo.edu.in',
    now()
  )
  on conflict (student_id) do update
  set
    student_usn = excluded.student_usn,
    student_name = excluded.student_name,
    parent_name = excluded.parent_name,
    parent_relation = excluded.parent_relation,
    parent_email = excluded.parent_email,
    is_demo = excluded.is_demo,
    updated_at = now();

  return new;
end;
$$;

drop trigger if exists trg_sync_student_parent_email on public.students;
create trigger trg_sync_student_parent_email
  after insert or update of parent_email, parent_name, parent_relation, name, usn
  on public.students
  for each row
  execute function public.sync_student_parent_email();
