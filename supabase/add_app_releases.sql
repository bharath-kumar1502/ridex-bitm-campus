-- ============================================================================
-- RIDEX OTA Releases Table + Public Storage Bucket (`releases`)
-- Safe to run idempotently in Supabase SQL Editor.
-- ============================================================================

create extension if not exists pgcrypto;

create table if not exists public.app_releases (
  id uuid primary key default gen_random_uuid(),
  version_name text not null,
  bundle_url text not null,
  apk_url text,
  min_native_version_code integer not null default 1,
  force boolean not null default false,
  notes text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_app_releases_created_at_desc
  on public.app_releases (created_at desc);

alter table public.app_releases enable row level security;

grant usage on schema public to anon, authenticated;
grant select on public.app_releases to anon, authenticated;
revoke insert, update, delete on public.app_releases from anon, authenticated;

-- Public read-only access for mobile clients (no client insert/update/delete)
drop policy if exists "Public read app_releases" on public.app_releases;
create policy "Public read app_releases"
  on public.app_releases
  for select
  to anon, authenticated
  using (true);

-- Ensure public Storage bucket `releases` exists for OTA zip bundles & APK binaries
insert into storage.buckets (id, name, public)
values ('releases', 'releases', true)
on conflict (id) do update set public = true;

-- Public read-only access to objects inside `releases` (service role uploads via scripts/release.mjs)
drop policy if exists "Public read releases bucket" on storage.objects;
create policy "Public read releases bucket"
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'releases');
