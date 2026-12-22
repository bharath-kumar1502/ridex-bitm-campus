-- ==============================================================================
-- RIDEX (BITM Ballari) — 1 Lakh (100,000+) Users PostgreSQL Scaling Migration
-- Run in Supabase Dashboard -> SQL Editor (idempotent & safe on partial schemas)
-- ==============================================================================

-- 1. Enable trigram search extension so ILIKE '%query%' across 100k+ students uses GIN index scans
create extension if not exists pg_trgm;

-- Helper: creates an index only if the target table and all listed columns exist
create or replace function pg_temp.create_idx_if_cols(
  idx_name text,
  tbl_name text,
  cols_check text[],
  idx_sql text
) returns void language plpgsql as $$
declare
  col text;
  missing int;
begin
  if to_regclass('public.' || tbl_name) is null then
    return;
  end if;
  foreach col in array cols_check loop
    select count(*) into missing
    from information_schema.columns
    where table_schema = 'public' and table_name = tbl_name and column_name = col;
    if missing = 0 then
      return;
    end if;
  end loop;
  execute format('create index if not exists %I on public.%I %s', idx_name, tbl_name, idx_sql);
end;
$$;

-- 2. public.students (100,000+ rows): Login, Proctor Roster, Hosteller Scope & Admin Search
select pg_temp.create_idx_if_cols('students_email_lower_idx', 'students', array['email'], '(lower(email))');
select pg_temp.create_idx_if_cols('students_usn_upper_idx', 'students', array['usn'], '(upper(usn))');
select pg_temp.create_idx_if_cols('students_proctor_usn_idx', 'students', array['proctor_id', 'usn'], '(proctor_id, usn)');
select pg_temp.create_idx_if_cols('students_residence_gender_usn_idx', 'students', array['residence_type', 'gender', 'usn'], '(residence_type, gender, usn)');
select pg_temp.create_idx_if_cols('students_dept_sem_idx', 'students', array['department', 'semester'], '(department, semester)');
select pg_temp.create_idx_if_cols('students_name_trgm_idx', 'students', array['name'], 'using gin (name gin_trgm_ops)');
select pg_temp.create_idx_if_cols('students_usn_trgm_idx', 'students', array['usn'], 'using gin (usn gin_trgm_ops)');
select pg_temp.create_idx_if_cols('students_email_trgm_idx', 'students', array['email'], 'using gin (email gin_trgm_ops)');

-- 3. public.gate_passes (500,000+ rows): Security Queue, Warden Queue & Student Pass Lookup
select pg_temp.create_idx_if_cols('gate_passes_student_req_idx', 'gate_passes', array['student_id', 'requested_at'], '(student_id, requested_at desc)');
select pg_temp.create_idx_if_cols('gate_passes_usn_req_idx', 'gate_passes', array['usn', 'requested_at'], '(upper(usn), requested_at desc)');
select pg_temp.create_idx_if_cols('gate_passes_req_desc_idx', 'gate_passes', array['requested_at'], '(requested_at desc)');
select pg_temp.create_idx_if_cols('gate_passes_active_queue_idx', 'gate_passes', array['status', 'requested_at'], $$(status, requested_at desc) where status in ('PENDING', 'APPROVED')$$);
select pg_temp.create_idx_if_cols('gate_passes_hosteller_warden_idx', 'gate_passes', array['student_residence_type', 'warden_approval_status', 'requested_at'], $$(student_residence_type, warden_approval_status, requested_at desc) where student_residence_type = 'Hosteller'$$);
select pg_temp.create_idx_if_cols('gate_passes_date_status_idx', 'gate_passes', array['pass_date', 'status'], '(pass_date, status)');

-- 4. public.ride_requests: Same-Gender Ride Matching (Partial Index on OPEN rides)
select pg_temp.create_idx_if_cols('ride_requests_gender_created_idx', 'ride_requests', array['requester_gender', 'created_at'], '(requester_gender, created_at desc)');
select pg_temp.create_idx_if_cols('ride_requests_open_gender_date_idx', 'ride_requests', array['requester_gender', 'ride_date', 'created_at'], $$(requester_gender, ride_date, created_at desc) where status = 'OPEN'$$);
select pg_temp.create_idx_if_cols('ride_requests_requester_idx', 'ride_requests', array['requester_id', 'created_at'], '(requester_id, created_at desc)');

-- 5. public.proctor_notifications & parent_sms_logs
select pg_temp.create_idx_if_cols('proctor_notif_staff_status_idx', 'proctor_notifications', array['staff_id', 'status', 'created_at'], '(staff_id, status, created_at desc)');
select pg_temp.create_idx_if_cols('parent_sms_logs_created_idx', 'parent_sms_logs', array['created_at'], '(created_at desc)');
select pg_temp.create_idx_if_cols('parent_sms_logs_usn_idx', 'parent_sms_logs', array['student_usn', 'created_at'], '(upper(student_usn), created_at desc)');
select pg_temp.create_idx_if_cols('assignments_staff_active_idx', 'student_proctor_assignments', array['staff_id', 'is_active'], '(staff_id, is_active)');
select pg_temp.create_idx_if_cols('assignments_student_active_idx', 'student_proctor_assignments', array['student_id', 'is_active'], '(student_id, is_active)');

-- 6. Staff / Warden / Security / Admin Login Lookups
select pg_temp.create_idx_if_cols('staff_email_lower_idx', 'staff', array['email'], '(lower(email))');
select pg_temp.create_idx_if_cols('staff_id_upper_idx', 'staff', array['staff_id'], '(upper(staff_id))');
select pg_temp.create_idx_if_cols('wardens_email_lower_idx', 'wardens', array['email'], '(lower(email))');
select pg_temp.create_idx_if_cols('security_email_lower_idx', 'security_personnel', array['email'], '(lower(email))');
select pg_temp.create_idx_if_cols('admins_email_lower_idx', 'admins', array['email'], '(lower(email))');

-- 7. Update planner statistics for optimal Index Scan selection
do $$
declare
  t text;
begin
  foreach t in array array[
    'students', 'gate_passes', 'ride_requests', 'proctor_notifications',
    'parent_sms_logs', 'student_proctor_assignments', 'staff',
    'wardens', 'security_personnel', 'admins'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format('analyze public.%I', t);
    end if;
  end loop;
end;
$$;
