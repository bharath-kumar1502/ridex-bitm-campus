-- ============================================================
-- RIDEX (BITM Ballari) — Supabase PostgreSQL Schema
-- Paste this into Supabase Dashboard -> SQL Editor -> Run
-- ============================================================

-- 1. Students Master Table (Rows & Columns)
create table if not exists public.students (
  id text primary key,
  usn text unique not null,
  name text not null,
  gender text not null check (gender in ('Male', 'Female')),
  department text not null,
  semester text default '3rd Sem',
  email text unique not null,
  phone text default '',
  vehicle_type text default 'None' check (vehicle_type in ('None', 'Bike', 'Car')),
  vehicle_model text default '',
  parent_name text default '',
  parent_phone text default '',
  parent_email text default '',
  parent_relation text default 'Parent',
  location_opt_in boolean default true,
  created_at timestamptz default now()
);

-- 2. Request-Only Same-Gender Ride Requests
create table if not exists public.ride_requests (
  id text primary key,
  requester_id text references public.students(id) on delete cascade,
  requester_usn text not null,
  requester_name text not null,
  requester_gender text not null check (requester_gender in ('Male', 'Female')),
  source text not null,
  destination text not null,
  pickup_lat double precision,
  pickup_lng double precision,
  pickup_label text default '',
  dest_lat double precision,
  dest_lng double precision,
  dest_label text default '',
  rider_lat double precision,
  rider_lng double precision,
  source_lat double precision,
  source_lng double precision,
  ride_date date not null,
  ride_time text not null,
  vehicle_preference text default 'Any',
  notes text default '',
  status text default 'OPEN' check (status in ('OPEN', 'ACCEPTED', 'COMPLETED', 'CANCELLED')),
  accepted_by_usn text,
  accepted_by_name text,
  created_at timestamptz default now()
);

-- 3. Digital Campus Checkout Gate Passes
create table if not exists public.gate_passes (
  id text primary key,
  student_id text,
  student_name text not null,
  usn text not null,
  department text not null,
  phone text,
  reason text not null,
  destination text not null,
  pass_date date not null,
  expected_return_time text not null,
  status text default 'PENDING' check (status in ('PENDING', 'APPROVED', 'RETURNED', 'REJECTED')),
  exit_time timestamptz,
  return_time timestamptz,
  return_verified_by_security boolean default false,
  approved_by text,
  sms_status text check (sms_status in ('SENT', 'SIMULATED', 'FAILED')),
  sms_sent_at timestamptz,
  email_alert_status text check (email_alert_status in ('SENT', 'SIMULATED', 'FAILED')),
  email_sent_at timestamptz,
  notes text default '',
  created_at timestamptz default now()
);

-- Enable Row Level Security with demo access policies (tighten with Supabase Auth for production)
alter table public.students enable row level security;
create policy "Allow public read/write on students (demo)" on public.students
  for all using (true) with check (true);

-- Seed initial BITM Ballari Students
insert into public.students (id, usn, name, gender, department, semester, email, phone, vehicle_type, vehicle_model)
values
  ('stu-arshad', '3BR24CA009', 'Arshad Ali Khan', 'Male', 'MCA (Computer Applications)', '3rd Sem', 'arshad.3br24ca009@bitm.edu.in', '+91 98452 11092', 'Bike', 'Royal Enfield Hunter 350 (KA-34 EF 4821)'),
  ('stu-ananya', '3BR24CA033', 'Ananya Reddy', 'Female', 'ISE (Information Science)', '5th Sem', 'ananya.3br24ca033@bitm.edu.in', '+91 97390 19843', 'Bike', 'Honda Activa 6G (KA-34 EK 7710)'),
  ('stu-sneha', '3BR24CA014', 'Sneha Kulkarni', 'Female', 'MCA (Computer Applications)', '3rd Sem', 'sneha.3br24ca014@bitm.edu.in', '+91 97412 33890', 'Car', 'Maruti Baleno (KA-34 M 9012)'),
  ('stu-faisal', '3BR24CA042', 'Mohammed Faisal', 'Male', 'MCA (Computer Applications)', '3rd Sem', 'faisal.3br24ca042@bitm.edu.in', '+91 99004 51209', 'None', ''),
  ('stu-rohan', '3BR24CA021', 'Rohan Deshpande', 'Male', 'CSE (Computer Science)', '5th Sem', 'rohan.3br24ca021@bitm.edu.in', '+91 96118 22015', 'Car', 'Hyundai i20 (KA-34 N 3341)'),
  ('stu-priya', '3BR24CA019', 'Priya Patil', 'Female', 'ECE (Electronics & Comm.)', '5th Sem', 'priya.3br24ca019@bitm.edu.in', '+91 94801 77421', 'None', '')
on conflict (usn) do nothing;
