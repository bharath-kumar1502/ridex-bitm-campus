-- ============================================================
-- RIDEX (BITM Ballari) — Add Parent SMS Tracking to gate_passes
-- Run in Supabase Dashboard -> SQL Editor if gate_passes already exists
-- ============================================================

alter table public.gate_passes
  add column if not exists sms_status text
    check (sms_status in ('SENT', 'SIMULATED', 'FAILED')),
  add column if not exists sms_sent_at timestamptz;
