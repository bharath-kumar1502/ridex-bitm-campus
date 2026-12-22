-- ============================================================================
-- RIDEX Dynamic Gate QR Replay Protection (`gate_used_tokens`)
-- One-time use storage for scanned gate tokens + pass IDs (90s TTL).
-- Safe to run idempotently.
-- ============================================================================

create extension if not exists pgcrypto;

create table if not exists public.gate_used_tokens (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null,
  pass_id text not null,
  used_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '90 seconds'),
  constraint gate_used_tokens_token_pass_unique unique (token_hash, pass_id)
);

create index if not exists idx_gate_used_tokens_expires_at
  on public.gate_used_tokens (expires_at);

alter table public.gate_used_tokens enable row level security;

-- Lock down table from direct client access; only service_role (Edge Functions) accesses it.
revoke all on public.gate_used_tokens from anon, authenticated;
