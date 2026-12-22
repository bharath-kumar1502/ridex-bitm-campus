import { createClient } from '@supabase/supabase-js';

const runtimeEnv = typeof window !== 'undefined' && window.__ENV__ ? window.__ENV__ : {};
const supabaseUrl = (runtimeEnv.VITE_SUPABASE_URL || import.meta.env.VITE_SUPABASE_URL || '').trim();
const supabaseAnonKey = (
  runtimeEnv.VITE_SUPABASE_ANON_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  ''
).trim();

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

// --- STUDENTS ---
export function fromDbStudentRow(row) {
  const gender = String(row.gender || 'Male').toLowerCase().startsWith('f') ? 'Female' : 'Male';
  const usn = String(row.usn || '').toUpperCase();
  const demoParentEmail = usn ? `parent.${usn.toLowerCase()}@bitm-demo.edu.in` : '';
  return {
    id: row.id || `stu-${row.usn?.toLowerCase() || Date.now()}`,
    role: 'student',
    usn,
    name: row.name || '',
    gender,
    department: row.department || 'MCA (Computer Applications)',
    semester: row.semester || '3rd Sem',
    email: row.email || '',
    password: row.password || 'bitm@123',
    phone: row.phone || '',
    vehicleType: row.vehicle_type || 'None',
    vehicleModel: row.vehicle_model || '',
    residenceType:
      row.residence_type || ((row.vehicle_type || 'None') === 'None' ? 'Hosteller' : 'Day Scholar'),
    proctorId: row.proctor_id || null,
    proctorName: row.proctor_name || '',
    parentName: row.parent_name || '',
    parentPhone: row.parent_phone || '',
    parentEmail: row.parent_email || demoParentEmail,
    parentRelation: row.parent_relation || 'Parent',
    faceStatus: row.face_status || 'UNENROLLED',
    faceConsentAt: row.face_consent_at || null,
    idCardPhotoUrl: row.id_card_photo_url || '',
    avatarColor:
      gender === 'Female' ? 'from-pink-500 to-rose-600' : 'from-indigo-500 to-violet-600',
  };
}

export function toDbStudentRow(student) {
  return {
    id: student.id,
    usn: String(student.usn || '').toUpperCase(),
    name: student.name,
    gender: student.gender === 'Female' ? 'Female' : 'Male',
    department: student.department || 'MCA (Computer Applications)',
    semester: student.semester || '3rd Sem',
    email: student.email,
    password: student.password || 'bitm@123',
    phone: student.phone || '',
    vehicle_type: student.vehicleType || 'None',
    vehicle_model: student.vehicleModel || '',
    residence_type:
      student.residenceType || ((student.vehicleType || 'None') === 'None' ? 'Hosteller' : 'Day Scholar'),
    proctor_id: student.proctorId || null,
    proctor_name: student.proctorName || '',
    parent_name: student.parentName || '',
    parent_phone: student.parentPhone || '',
    ...(student.parentEmail ? { parent_email: student.parentEmail.trim().toLowerCase() } : {}),
    parent_relation: student.parentRelation || 'Parent',
  };
}

// --- SECURITY PERSONNEL ---
export function fromDbSecurityRow(row) {
  return {
    id: row.id,
    role: 'security',
    usn: row.badge_id,
    badgeId: row.badge_id,
    name: row.name,
    email: row.email,
    password: row.password,
    phone: row.phone || '',
    gateAssigned: row.gate_assigned || 'BITM Main Gate #1',
    shift: row.shift || 'Morning',
    department: row.department || `Campus Security — ${row.gate_assigned || 'Main Gate'}`,
    vehicleType: 'None',
    vehicleModel: '',
    avatarColor: 'from-emerald-500 to-teal-600',
  };
}

// --- HOSTEL WARDENS ---
export function fromDbWardenRow(row) {
  return {
    id: row.id,
    role: 'warden',
    usn: row.warden_id,
    wardenId: row.warden_id,
    name: row.name,
    email: row.email,
    password: row.password,
    hostelAssigned: row.hostel_assigned || 'BITM Hostel',
    genderScope: row.gender_scope === 'Female' ? 'Female' : 'Male',
    phone: row.phone || '',
    department: row.department || 'Hostel Administration — BITM Ballari',
    vehicleType: 'None',
    vehicleModel: '',
    avatarColor:
      row.gender_scope === 'Female'
        ? 'from-fuchsia-600 to-pink-600'
        : 'from-violet-600 to-indigo-700',
  };
}

// --- CAMPUS ADMINS ---
export function fromDbAdminRow(row) {
  return {
    id: row.id,
    role: 'admin',
    usn: row.admin_id,
    adminId: row.admin_id,
    name: row.name,
    email: row.email,
    password: row.password,
    designation: row.designation || 'BITM Administration',
    department: row.department || 'BITM Administration',
    phone: row.phone || '',
    vehicleType: 'None',
    vehicleModel: '',
    avatarColor: 'from-slate-700 to-indigo-700',
  };
}

// --- STAFF / FACULTY PROCTORS ---
export function fromDbStaffRow(row) {
  return {
    id: row.id,
    role: 'proctor',
    usn: row.staff_id,
    staffId: row.staff_id,
    name: row.name,
    email: row.email,
    password: row.password,
    department: row.department,
    designation: row.designation || 'Assistant Professor & Proctor',
    phone: row.phone || '',
    cabin: row.cabin || '',
    isProctor: Boolean(row.is_proctor ?? true),
    createdAt: row.created_at,
    avatarColor: 'from-blue-600 to-cyan-600',
  };
}

export function toDbStaffRow(staff) {
  return {
    id: staff.id,
    staff_id: staff.staffId,
    name: staff.name,
    email: staff.email,
    password: staff.password || 'proctor@123',
    department: staff.department,
    designation: staff.designation || 'Assistant Professor & Proctor',
    phone: staff.phone || '',
    cabin: staff.cabin || '',
    is_proctor: Boolean(staff.isProctor ?? true),
  };
}

// --- STUDENT-PROCTOR ASSIGNMENTS ---
export function fromDbAssignmentRow(row) {
  return {
    id: row.id,
    studentId: row.student_id,
    staffId: row.staff_id,
    assignedBy: row.assigned_by || 'Admin',
    assignedAt: row.assigned_at,
    isActive: Boolean(row.is_active ?? true),
    notes: row.notes || '',
  };
}

export function toDbAssignmentRow(asgn) {
  return {
    id: asgn.id,
    student_id: asgn.studentId,
    staff_id: asgn.staffId,
    assigned_by: asgn.assignedBy || 'Admin',
    assigned_at: asgn.assignedAt || new Date().toISOString(),
    is_active: Boolean(asgn.isActive ?? true),
    notes: asgn.notes || '',
  };
}

// --- PROCTOR CAMPUS EXIT NOTIFICATIONS ---
export function fromDbProctorNotificationRow(row) {
  return {
    id: row.id,
    staffId: row.staff_id,
    studentId: row.student_id,
    studentName: row.student_name,
    studentUsn: row.student_usn,
    gatePassId: row.gate_pass_id || null,
    exitTime: row.exit_time,
    reason: row.reason,
    destination: row.destination || '',
    expectedReturnTime: row.expected_return_time || '',
    notReturningToday: Boolean(row.not_returning_today),
    status: row.status || 'unread',
    createdAt: row.created_at,
  };
}

export function toDbProctorNotificationRow(notif) {
  return {
    id: notif.id,
    staff_id: notif.staffId,
    student_id: notif.studentId,
    student_name: notif.studentName,
    student_usn: notif.studentUsn,
    gate_pass_id: notif.gatePassId || null,
    exit_time: notif.exitTime || new Date().toISOString(),
    reason: notif.reason,
    destination: notif.destination || '',
    expected_return_time: notif.expectedReturnTime || '',
    not_returning_today: Boolean(notif.notReturningToday),
    status: notif.status || 'unread',
    created_at: notif.createdAt || new Date().toISOString(),
  };
}

// --- PARENT SMS DISPATCH LOGS ---
export function fromDbParentSmsLogRow(row) {
  return {
    id: row.id,
    studentId: row.student_id,
    studentName: row.student_name,
    studentUsn: row.student_usn,
    gatePassId: row.gate_pass_id || null,
    recipientPhone: row.recipient_phone,
    recipientName: row.recipient_name,
    recipientRelation: row.recipient_relation || 'Parent',
    messageBody: row.message_body,
    status: row.status || 'DELIVERED',
    exitTime: row.exit_time,
    reason: row.reason,
    gateCheckpoint: row.gate_checkpoint || 'BITM Main Gate #1',
    createdAt: row.created_at,
  };
}

export function toDbParentSmsLogRow(sms) {
  return {
    id: sms.id,
    student_id: sms.studentId,
    student_name: sms.studentName,
    student_usn: sms.studentUsn,
    gate_pass_id: sms.gatePassId || null,
    recipient_phone: sms.recipientPhone,
    recipient_name: sms.recipientName,
    recipient_relation: sms.recipientRelation || 'Parent',
    message_body: sms.messageBody,
    status: sms.status || 'DELIVERED',
    exit_time: sms.exitTime || new Date().toISOString(),
    reason: sms.reason,
    gate_checkpoint: sms.gateCheckpoint || 'BITM Main Gate #1',
    created_at: sms.createdAt || new Date().toISOString(),
  };
}

// --- RIDE REQUESTS ---
export function fromDbRideRequestRow(row) {
  const pickupLat =
    row.pickup_lat != null
      ? Number(row.pickup_lat)
      : Array.isArray(row.source_coords) && row.source_coords.length === 2
        ? Number(row.source_coords[0])
        : null;
  const pickupLng =
    row.pickup_lng != null
      ? Number(row.pickup_lng)
      : Array.isArray(row.source_coords) && row.source_coords.length === 2
        ? Number(row.source_coords[1])
        : null;
  const destLat =
    row.dest_lat != null
      ? Number(row.dest_lat)
      : Array.isArray(row.destination_coords) && row.destination_coords.length === 2
        ? Number(row.destination_coords[0])
        : null;
  const destLng =
    row.dest_lng != null
      ? Number(row.dest_lng)
      : Array.isArray(row.destination_coords) && row.destination_coords.length === 2
        ? Number(row.destination_coords[1])
        : null;
  const riderLat =
    row.rider_lat != null
      ? Number(row.rider_lat)
      : row.accepted_by?.riderLat != null
        ? Number(row.accepted_by.riderLat)
        : null;
  const riderLng =
    row.rider_lng != null
      ? Number(row.rider_lng)
      : row.accepted_by?.riderLng != null
        ? Number(row.accepted_by.riderLng)
        : null;

  const sourceCoords =
    Number.isFinite(pickupLat) && Number.isFinite(pickupLng)
      ? [pickupLat, pickupLng]
      : row.source_coords || null;
  const destinationCoords =
    Number.isFinite(destLat) && Number.isFinite(destLng)
      ? [destLat, destLng]
      : row.destination_coords || null;

  return {
    id: row.id,
    requesterId: row.requester_id,
    requesterName: row.requester_name,
    requesterUsn: row.requester_usn,
    requesterDept: row.requester_dept || 'MCA',
    requesterPhone: row.requester_phone || '',
    requesterGender: row.requester_gender === 'Female' ? 'Female' : 'Male',
    source: row.source,
    destination: row.destination,
    pickupLabel: row.pickup_label || row.source || '',
    destLabel: row.dest_label || row.destination || '',
    pickupLat: Number.isFinite(pickupLat) ? pickupLat : null,
    pickupLng: Number.isFinite(pickupLng) ? pickupLng : null,
    destLat: Number.isFinite(destLat) ? destLat : null,
    destLng: Number.isFinite(destLng) ? destLng : null,
    riderLat: Number.isFinite(riderLat) ? riderLat : null,
    riderLng: Number.isFinite(riderLng) ? riderLng : null,
    sourceCoords,
    destinationCoords,
    date: row.ride_date,
    time: row.ride_time,
    vehiclePreference: row.vehicle_preference || 'Any',
    seatsNeeded: row.seats_needed || 1,
    notes: row.notes || '',
    status: row.status || 'OPEN',
    acceptedBy: row.accepted_by || null,
    createdAt: row.created_at,
  };
}

export function toDbRideRequestCoreRow(req) {
  return {
    id: req.id,
    requester_id: req.requesterId,
    requester_name: req.requesterName,
    requester_usn: req.requesterUsn,
    requester_dept: req.requesterDept || 'MCA',
    requester_phone: req.requesterPhone || '',
    requester_gender: req.requesterGender === 'Female' ? 'Female' : 'Male',
    source: req.source,
    destination: req.destination,
    source_coords: req.sourceCoords || null,
    destination_coords: req.destinationCoords || null,
    ride_date: req.date,
    ride_time: req.time,
    vehicle_preference: req.vehiclePreference || 'Any',
    seats_needed: req.seatsNeeded || 1,
    notes: req.notes || '',
    status: req.status || 'OPEN',
    accepted_by: req.acceptedBy || null,
    created_at: req.createdAt || new Date().toISOString(),
  };
}

export function toDbRideRequestRow(req) {
  const sLat = req.pickupLat ?? (Array.isArray(req.sourceCoords) ? req.sourceCoords[0] : null);
  const sLng = req.pickupLng ?? (Array.isArray(req.sourceCoords) ? req.sourceCoords[1] : null);
  const dLat = req.destLat ?? (Array.isArray(req.destinationCoords) ? req.destinationCoords[0] : null);
  const dLng = req.destLng ?? (Array.isArray(req.destinationCoords) ? req.destinationCoords[1] : null);
  const rLat = req.riderLat ?? req.acceptedBy?.riderLat ?? null;
  const rLng = req.riderLng ?? req.acceptedBy?.riderLng ?? null;

  return {
    ...toDbRideRequestCoreRow(req),
    pickup_lat: sLat,
    pickup_lng: sLng,
    pickup_label: req.pickupLabel || req.source || '',
    dest_lat: dLat,
    dest_lng: dLng,
    dest_label: req.destLabel || req.destination || '',
    rider_lat: rLat,
    rider_lng: rLng,
  };
}

// --- GATE PASSES ---
export function fromDbGatePassRow(row) {
  return {
    id: row.id,
    studentId: row.student_id,
    studentName: row.student_name,
    usn: row.usn,
    department: row.department,
    phone: row.phone || '',
    reason: row.reason,
    destination: row.destination,
    date: row.pass_date,
    requestedAt: row.requested_at,
    expectedReturnTime: row.expected_return_time,
    notReturningToday: Boolean(row.not_returning_today),
    studentResidenceType: row.student_residence_type || 'Day Scholar',
    studentGender: row.student_gender || 'Male',
    wardenApprovalStatus: row.warden_approval_status || 'NOT_REQUIRED',
    wardenApprovedBy: row.warden_approved_by || null,
    wardenApprovedAt: row.warden_approved_at || null,
    status: row.status,
    exitTime: row.exit_time,
    returnTime: row.return_time,
    studentMarkedReturn: Boolean(row.student_marked_return),
    returnVerifiedBySecurity: Boolean(row.return_verified_by_security),
    approvedBy: row.approved_by,
    rejectionReason: row.rejection_reason || undefined,
    gateCheckpoint: row.gate_checkpoint || 'BITM Main Gate #1',
    smsStatus: row.sms_status || null,
    smsSentAt: row.sms_sent_at || null,
    emailAlertStatus: row.email_alert_status || row.sms_status || null,
    emailSentAt: row.email_sent_at || row.sms_sent_at || null,
    notes: row.notes || '',
  };
}

export function toDbGatePassRow(pass) {
  return {
    id: pass.id,
    student_id: pass.studentId,
    student_name: pass.studentName,
    usn: pass.usn,
    department: pass.department,
    phone: pass.phone || '',
    reason: pass.reason,
    destination: pass.destination,
    pass_date: pass.date,
    requested_at: pass.requestedAt || new Date().toISOString(),
    expected_return_time: pass.expectedReturnTime,
    not_returning_today: Boolean(pass.notReturningToday),
    student_residence_type: pass.studentResidenceType || 'Day Scholar',
    student_gender: pass.studentGender || 'Male',
    warden_approval_status: pass.wardenApprovalStatus || 'NOT_REQUIRED',
    warden_approved_by: pass.wardenApprovedBy || null,
    warden_approved_at: pass.wardenApprovedAt || null,
    status: pass.status,
    exit_time: pass.exitTime || null,
    return_time: pass.returnTime || null,
    student_marked_return: Boolean(pass.studentMarkedReturn),
    return_verified_by_security: Boolean(pass.returnVerifiedBySecurity),
    approved_by: pass.approvedBy || null,
    rejection_reason: pass.rejectionReason || null,
    gate_checkpoint: pass.gateCheckpoint || 'BITM Main Gate #1',
    ...(pass.smsStatus ? { sms_status: pass.smsStatus } : {}),
    ...(pass.smsSentAt ? { sms_sent_at: pass.smsSentAt } : {}),
    ...(pass.emailAlertStatus ? { email_alert_status: pass.emailAlertStatus } : {}),
    ...(pass.emailSentAt ? { email_sent_at: pass.emailSentAt } : {}),
    notes: pass.notes || '',
  };
}
