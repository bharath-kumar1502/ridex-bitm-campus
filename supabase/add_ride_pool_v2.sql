-- ============================================================
-- RIDEX Ride Pool v2: Rapido-Style Free Campus Pooling
-- Enforces strict location privacy, RLS, same-gender verification,
-- state machine audit trail, ratings, SOS alerts, and 1-min purge.
-- ============================================================

-- 1. Extend public.students with Ride Pool profile & safety fields (safe/idempotent)
alter table public.students
  add column if not exists is_verified boolean not null default true,
  add column if not exists plate_number text not null default '',
  add column if not exists helmet_note text not null default 'Helmet provided',
  add column if not exists rating_avg numeric(3,2) not null default 5.00,
  add column if not exists rating_count integer not null default 0,
  add column if not exists rides_given integer not null default 0,
  add column if not exists cancel_count_24h integer not null default 0,
  add column if not exists suspended_until timestamptz,
  add column if not exists flagged_for_review boolean not null default false;

-- Populate sample plate numbers on seeded vehicle owners where blank
update public.students
set plate_number = substring(vehicle_model from '\(([^)]+)\)')
where coalesce(trim(plate_number), '') = ''
  and vehicle_model ~ '\([^)]+\)';

-- 2. Rides table (authoritative pool ride state)
create table if not exists public.rides (
  id uuid primary key default gen_random_uuid(),
  passenger_id text not null references public.students(id) on delete cascade,
  passenger_first_name text not null default '',
  passenger_gender text not null check (passenger_gender in ('Male', 'Female')),
  passenger_phone text not null default '',
  passenger_rating numeric(3,2) not null default 5.00,
  rider_id text references public.students(id) on delete set null,
  rider_name text,
  rider_phone text,
  rider_vehicle_type text,
  rider_vehicle_model text,
  rider_plate text,
  rider_helmet_note text,
  rider_rating numeric(3,2),
  pickup_lat double precision not null,
  pickup_lng double precision not null,
  pickup_text text not null,
  drop_lat double precision not null,
  drop_lng double precision not null,
  drop_text text not null,
  vehicle_pref text not null default 'any' check (vehicle_pref in ('bike', 'car', 'any')),
  note text not null default '',
  scheduled_for timestamptz,
  status text not null default 'requested'
    check (status in ('requested', 'accepted', 'arrived', 'started', 'completed', 'cancelled', 'expired')),
  requested_at timestamptz not null default now(),
  accepted_at timestamptz,
  arrived_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  boarded_confirmed_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by text,
  cancel_reason text,
  distance_m integer not null default 0,
  duration_s integer not null default 0,
  search_batch integer not null default 1,
  expires_at timestamptz not null default (now() + interval '2 minutes'),
  notify_guardian boolean not null default false,
  share_token text unique not null default encode(gen_random_bytes(16), 'hex'),
  has_sos boolean not null default false,
  purge_locations_after timestamptz
);

create index if not exists rides_passenger_req_idx on public.rides (passenger_id, requested_at desc);
create index if not exists rides_rider_req_idx on public.rides (rider_id, requested_at desc);
create index if not exists rides_status_exp_idx on public.rides (status, expires_at);
create index if not exists rides_purge_idx on public.rides (purge_locations_after)
  where purge_locations_after is not null;

-- 3. Online rider coarse presence (ZERO client reads — server / SECURITY DEFINER only)
create table if not exists public.rider_presence (
  rider_id text primary key references public.students(id) on delete cascade,
  is_online boolean not null default false,
  last_lat double precision,
  last_lng double precision,
  vehicle_type text not null default 'Bike',
  gender text not null default 'Male',
  is_verified boolean not null default true,
  updated_at timestamptz not null default now()
);

create index if not exists rider_presence_online_idx
  on public.rider_presence (is_online, gender, updated_at desc)
  where is_online = true;

-- 4. Ephemeral active ride live location (1 row per active ride, purged 1 min after end, NO trail history)
create table if not exists public.ride_locations (
  ride_id uuid primary key references public.rides(id) on delete cascade,
  rider_lat double precision not null,
  rider_lng double precision not null,
  heading double precision,
  updated_at timestamptz not null default now()
);

-- 5. Directed ride offers (nearest 5 -> expanded batch; riders see ONLY their own offers)
create table if not exists public.ride_offers (
  id bigint generated always as identity primary key,
  ride_id uuid not null references public.rides(id) on delete cascade,
  rider_id text not null references public.students(id) on delete cascade,
  batch_no integer not null default 1,
  distance_to_pickup_m integer not null default 0,
  status text not null default 'offered'
    check (status in ('offered', 'declined', 'accepted', 'timed_out')),
  offered_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '25 seconds'),
  responded_at timestamptz,
  constraint ride_offers_unique_pair unique (ride_id, rider_id)
);

create index if not exists ride_offers_rider_status_idx on public.ride_offers (rider_id, status, offered_at desc);
create index if not exists ride_offers_ride_idx on public.ride_offers (ride_id, status);

-- 6. Immutable ride state transition log (Admin-only SELECT)
create table if not exists public.ride_events (
  id bigint generated always as identity primary key,
  ride_id uuid not null references public.rides(id) on delete cascade,
  event text not null,
  actor_id text,
  lat double precision,
  lng double precision,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists ride_events_ride_idx on public.ride_events (ride_id, created_at desc);

-- 7. Bidirectional ratings (one per direction per ride)
create table if not exists public.ratings (
  id bigint generated always as identity primary key,
  ride_id uuid not null references public.rides(id) on delete cascade,
  from_user text not null references public.students(id) on delete cascade,
  to_user text not null references public.students(id) on delete cascade,
  stars integer not null check (stars between 1 and 5),
  tags text[] not null default '{}',
  comment text not null default '',
  created_at timestamptz not null default now(),
  constraint ratings_unique_direction unique (ride_id, from_user)
);

create index if not exists ratings_to_user_idx on public.ratings (to_user, created_at desc);

-- 8. In-ride chat messages (active ride participants only)
create table if not exists public.ride_messages (
  id bigint generated always as identity primary key,
  ride_id uuid not null references public.rides(id) on delete cascade,
  sender_id text not null references public.students(id) on delete cascade,
  sender_name text not null default '',
  body text not null,
  created_at timestamptz not null default now()
);

create index if not exists ride_messages_ride_idx on public.ride_messages (ride_id, created_at asc);

-- 9. Safety SOS alerts & issue reports
create table if not exists public.sos_alerts (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides(id) on delete cascade,
  triggered_by text not null references public.students(id) on delete cascade,
  lat double precision,
  lng double precision,
  guardian_notified boolean not null default false,
  status text not null default 'active' check (status in ('active', 'resolved')),
  resolved_by text,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists sos_alerts_status_idx on public.sos_alerts (status, created_at desc);

create table if not exists public.ride_reports (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides(id) on delete cascade,
  reporter_id text not null references public.students(id) on delete cascade,
  reported_user_id text not null references public.students(id) on delete cascade,
  reason text not null,
  details text not null default '',
  status text not null default 'open' check (status in ('open', 'reviewed', 'dismissed')),
  created_at timestamptz not null default now()
);

create index if not exists ride_reports_status_idx on public.ride_reports (status, created_at desc);

-- 10. FCM device tokens
create table if not exists public.push_tokens (
  user_id text not null,
  token text not null,
  platform text not null default 'android',
  updated_at timestamptz not null default now(),
  primary key (user_id, token)
);

-- 11. Helper functions for JWT app_metadata claims (trusted server claims only)
create or replace function public.ridex_uid()
returns text
language sql
stable
as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'ridex_id', '');
$$;

create or replace function public.ridex_role()
returns text
language sql
stable
as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'ridex_role', '');
$$;

-- 12. Strictly Enforce RLS on ALL Ride Pool tables (deny-by-default)
alter table public.rides enable row level security;
alter table public.rider_presence enable row level security;
alter table public.ride_locations enable row level security;
alter table public.ride_offers enable row level security;
alter table public.ride_events enable row level security;
alter table public.ratings enable row level security;
alter table public.ride_messages enable row level security;
alter table public.sos_alerts enable row level security;
alter table public.ride_reports enable row level security;
alter table public.push_tokens enable row level security;

-- Revoke all direct privileges from anon on all private ride tables
revoke all on public.rider_presence from anon, authenticated;
revoke all on public.rides from anon;
revoke all on public.ride_locations from anon;
revoke all on public.ride_offers from anon;
revoke all on public.ride_events from anon;
revoke all on public.ratings from anon;
revoke all on public.ride_messages from anon;
revoke all on public.sos_alerts from anon;
revoke all on public.ride_reports from anon;
revoke all on public.push_tokens from anon;

-- Grant only needed privileges to authenticated (RLS still filters every row)
grant select on public.rides to authenticated;
grant select on public.ride_locations to authenticated;
grant select on public.ride_offers to authenticated;
grant select on public.ride_events to authenticated;
grant select on public.ratings to authenticated;
grant select, insert on public.ride_messages to authenticated;
grant select on public.sos_alerts to authenticated;
grant select on public.ride_reports to authenticated;
grant select, insert, update, delete on public.push_tokens to authenticated;

-- rides RLS: Passenger owns ride, Rider offered or assigned, or Admin
drop policy if exists rides_select_policy on public.rides;
create policy rides_select_policy on public.rides
  for select to authenticated
  using (
    passenger_id = public.ridex_uid()
    or rider_id = public.ridex_uid()
    or public.ridex_role() = 'admin'
    or exists (
      select 1 from public.ride_offers ro
      where ro.ride_id = rides.id
        and ro.rider_id = public.ridex_uid()
        and ro.status = 'offered'
    )
  );

-- ride_locations RLS: ONLY active ride's passenger/rider, OR admin when has_sos = true
drop policy if exists ride_locations_select_policy on public.ride_locations;
create policy ride_locations_select_policy on public.ride_locations
  for select to authenticated
  using (
    exists (
      select 1 from public.rides r
      where r.id = ride_locations.ride_id
        and (
          (
            r.status in ('accepted', 'arrived', 'started')
            and (r.passenger_id = public.ridex_uid() or r.rider_id = public.ridex_uid())
          )
          or (
            public.ridex_role() = 'admin'
            and r.has_sos = true
            and r.status in ('accepted', 'arrived', 'started')
          )
        )
    )
  );

-- ride_offers RLS: Rider sees own offers or Admin sees all
drop policy if exists ride_offers_select_policy on public.ride_offers;
create policy ride_offers_select_policy on public.ride_offers
  for select to authenticated
  using (
    rider_id = public.ridex_uid()
    or public.ridex_role() = 'admin'
  );

-- ride_events RLS: Admin-only SELECT
drop policy if exists ride_events_admin_select on public.ride_events;
create policy ride_events_admin_select on public.ride_events
  for select to authenticated
  using (public.ridex_role() = 'admin');

-- ratings RLS: Parties or Admin
drop policy if exists ratings_select_policy on public.ratings;
create policy ratings_select_policy on public.ratings
  for select to authenticated
  using (
    from_user = public.ridex_uid()
    or to_user = public.ridex_uid()
    or public.ridex_role() = 'admin'
  );

-- ride_messages RLS: Active ride participants only
drop policy if exists ride_messages_select_policy on public.ride_messages;
create policy ride_messages_select_policy on public.ride_messages
  for select to authenticated
  using (
    exists (
      select 1 from public.rides r
      where r.id = ride_messages.ride_id
        and r.status in ('accepted', 'arrived', 'started')
        and (r.passenger_id = public.ridex_uid() or r.rider_id = public.ridex_uid())
    )
  );

drop policy if exists ride_messages_insert_policy on public.ride_messages;
create policy ride_messages_insert_policy on public.ride_messages
  for insert to authenticated
  with check (
    sender_id = public.ridex_uid()
    and exists (
      select 1 from public.rides r
      where r.id = ride_messages.ride_id
        and r.status in ('accepted', 'arrived', 'started')
        and (r.passenger_id = public.ridex_uid() or r.rider_id = public.ridex_uid())
    )
  );

-- sos_alerts RLS: Triggering user or Admin
drop policy if exists sos_alerts_select_policy on public.sos_alerts;
create policy sos_alerts_select_policy on public.sos_alerts
  for select to authenticated
  using (
    triggered_by = public.ridex_uid()
    or public.ridex_role() in ('admin', 'security')
  );

-- ride_reports RLS: Reporter or Admin
drop policy if exists ride_reports_select_policy on public.ride_reports;
create policy ride_reports_select_policy on public.ride_reports
  for select to authenticated
  using (
    reporter_id = public.ridex_uid()
    or public.ridex_role() = 'admin'
  );

-- push_tokens RLS: Owner only
drop policy if exists push_tokens_owner_policy on public.push_tokens;
create policy push_tokens_owner_policy on public.push_tokens
  for all to authenticated
  using (user_id = public.ridex_uid())
  with check (user_id = public.ridex_uid());

-- 13. Location Purge Function (deletes location rows 1 min after ride ends; zero trail kept)
create or replace function public.purge_expired_ride_locations()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  deleted_count integer;
begin
  delete from public.ride_locations rl
  using public.rides r
  where rl.ride_id = r.id
    and (
      (r.purge_locations_after is not null and r.purge_locations_after <= now())
      or (
        r.status in ('completed', 'cancelled', 'expired')
        and coalesce(r.completed_at, r.cancelled_at, r.requested_at) <= now() - interval '1 minute'
      )
    );
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

revoke all on function public.purge_expired_ride_locations() from public, anon, authenticated;
grant execute on function public.purge_expired_ride_locations() to service_role;

-- Attempt to schedule pg_cron cleanup every minute if pg_cron extension is available
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('ridex_purge_ride_locations');
  end if;
exception when others then null;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'ridex_purge_ride_locations',
      '* * * * *',
      'select public.purge_expired_ride_locations();'
    );
  end if;
exception when others then null;
end $$;

-- 14. Realtime publication (rides, ride_offers, ride_locations, ride_messages, sos_alerts)
do $$
begin
  alter publication supabase_realtime add table public.rides;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.ride_offers;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.ride_locations;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.ride_messages;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.sos_alerts;
exception when duplicate_object then null;
end $$;
