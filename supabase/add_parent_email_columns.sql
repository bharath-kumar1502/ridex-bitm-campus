-- ============================================================
-- RIDEX (BITM Ballari) — Parent Email Alert Schema Update
-- Run in Supabase Dashboard -> SQL Editor
-- ============================================================

-- 1. Add parent_email to public.students & pre-seed demo emails
alter table public.students
  add column if not exists parent_email text default '';

update public.students
set parent_email = 'parent.' || lower(usn) || '@bitm-demo.edu.in'
where coalesce(trim(parent_email), '') = '';

-- 2. Add Resend Email tracking columns to public.gate_passes
alter table public.gate_passes
  add column if not exists email_alert_status text
    check (email_alert_status in ('SENT', 'SIMULATED', 'FAILED')),
  add column if not exists email_sent_at timestamptz;
