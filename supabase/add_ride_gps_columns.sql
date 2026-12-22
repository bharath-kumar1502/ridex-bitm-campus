-- ============================================================
-- RIDEX (BITM Ballari) — Ride Pool GPS & 2-Leg Routing Columns
-- Run in Supabase Dashboard -> SQL Editor
-- ============================================================

alter table public.ride_requests
  add column if not exists pickup_lat double precision,
  add column if not exists pickup_lng double precision,
  add column if not exists pickup_label text default '',
  add column if not exists dest_lat double precision,
  add column if not exists dest_lng double precision,
  add column if not exists dest_label text default '',
  add column if not exists rider_lat double precision,
  add column if not exists rider_lng double precision;
