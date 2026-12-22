import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { buildEmptyInitialState } from '../data/seedData';
import {
  getTodayISO,
  getGatePassWindowStatus,
  formatTime,
  formatTime24To12,
} from '../utils/formatters';
import {
  invokeParentExitEmailEdgeFunction,
  getDemoParentEmail,
} from '../utils/emailGateway';
import {
  supabase,
  isSupabaseConfigured,
  fromDbStudentRow,
  toDbStudentRow,
  fromDbWardenRow,
  fromDbSecurityRow,
  fromDbAdminRow,
  fromDbStaffRow,
  toDbStaffRow,
  fromDbAssignmentRow,
  toDbAssignmentRow,
  fromDbProctorNotificationRow,
  toDbProctorNotificationRow,
  fromDbParentSmsLogRow,
  toDbParentSmsLogRow,
  fromDbRideRequestRow,
  toDbRideRequestRow,
  toDbRideRequestCoreRow,
  fromDbGatePassRow,
  toDbGatePassRow,
} from '../lib/supabaseClient';
import {
  BALLARI_CITY_CENTER,
  getLocationCoords,
  haversineKm,
} from '../data/ballariLocations';
import { getCurrentGpsPosition } from '../lib/location';
import { getDeviceBindingMetadata } from '../lib/deviceBinding';

const STORAGE_KEY = 'ridex_bitm_platform_fresh_v1';
const THEME_KEY = 'ridex_bitm_theme_v1';

const AppContext = createContext(null);

function loadInitialState() {
  const empty = buildEmptyInitialState();
  try {
    const raw =
      localStorage.getItem(STORAGE_KEY) ||
      localStorage.getItem('albix_bitm_platform_fresh_v1');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.students)) {
        return {
          ...empty,
          ...parsed,
          isAuthenticated: false,
        };
      }
    }
  } catch (err) {
    console.warn('Could not load saved RIDEX state:', err);
  }
  return {
    ...empty,
    isAuthenticated: false,
    activeRole: 'student',
  };
}

export function AppProvider({ children }) {
  const [state, setState] = useState(loadInitialState);
  const stateRef = React.useRef(state);
  stateRef.current = state;
  const [darkMode, setDarkMode] = useState(true);
  const [toasts, setToasts] = useState([]);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [supabaseStatus, setSupabaseStatus] = useState(
    isSupabaseConfigured ? 'connecting' : 'local'
  );
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [dbCounts, setDbCounts] = useState({
    students: null,
    gatePasses: null,
    openRides: null,
    staff: null,
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('dark');
    try {
      localStorage.setItem(THEME_KEY, 'dark');
    } catch {}
  }, [darkMode]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Bounded, QuotaExceeded-safe localStorage persistence (crucial when DB scales to 100k+ rows)
  useEffect(() => {
    const payload = isSupabaseConfigured
      ? {
          ...state,
          students: (state.students || []).slice(0, 120),
          gatePasses: (state.gatePasses || []).slice(0, 120),
          rideRequests: (state.rideRequests || []).slice(0, 100),
          proctorNotifications: (state.proctorNotifications || []).slice(0, 60),
          parentSmsLogs: (state.parentSmsLogs || []).slice(0, 60),
          proctorAssignments: (state.proctorAssignments || []).slice(0, 120),
        }
      : state;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (err) {
      // Fallback: persist minimal authenticated session without heavy lists if mobile storage is tight
      try {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            ...buildEmptyInitialState(),
            isAuthenticated: state.isAuthenticated,
            activeRole: state.activeRole,
            users: state.users,
            notifications: (state.notifications || []).slice(0, 20),
          })
        );
      } catch (innerErr) {
        console.warn('Failed to persist RIDEX state:', innerErr);
      }
    }
  }, [state]);

  const addToast = useCallback((title, message = '', type = 'info', durationMs = 5000) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, title, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, durationMs);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushNotification = useCallback((targetRole, title, message, type = 'info', meta = {}) => {
    const notif = {
      id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      targetRole,
      title,
      message,
      type,
      ...meta,
      createdAt: new Date().toISOString(),
      read: false,
    };
    setState((prev) => ({
      ...prev,
      notifications: [notif, ...prev.notifications].slice(0, 40),
    }));
  }, []);

  // Role-scoped, bounded live sync from Supabase PostgreSQL (safe at 1,00,000+ users)
  const syncStudentsFromSupabase = useCallback(async (roleOverride = null, userOverride = null) => {
    if (!supabase) return;
    try {
      setSupabaseStatus('connecting');
      const liveState = stateRef.current;
      const role = roleOverride || (liveState.isAuthenticated ? liveState.activeRole : null);
      const user = userOverride || (role ? liveState.users?.[role] : null);

      // 1. Anonymous landing screen: verify connectivity with zero-payload HEAD count instead of dumping 10 tables
      if (!role || !user) {
        const { error: pingError } = await supabase
          .from('students')
          .select('id', { count: 'exact', head: true });
        if (pingError) throw pingError;
        setSupabaseStatus('connected');
        return;
      }

      // 2. STUDENT VIEW: only own record, own passes, same-gender active rides, and own assigned proctor
      if (role === 'student') {
        const stuUsn = String(user.usn || '').toUpperCase();
        const gender = user.gender === 'Female' ? 'Female' : 'Male';
        const [stuRes, passRes, reqRes, proctorRes] = await Promise.all([
          supabase.from('students').select('*').eq('id', user.id).limit(1),
          supabase
            .from('gate_passes')
            .select('*')
            .or(`student_id.eq.${user.id},usn.eq.${stuUsn}`)
            .order('requested_at', { ascending: false })
            .limit(100),
          supabase
            .from('ride_requests')
            .select('*')
            .eq('requester_gender', gender)
            .order('created_at', { ascending: false })
            .limit(150),
          user.proctorId
            ? supabase.from('staff').select('*').eq('id', user.proctorId).limit(1)
            : Promise.resolve({ data: [], error: null }),
        ]);

        if (stuRes.error) throw stuRes.error;
        if (passRes.error) throw passRes.error;
        if (reqRes.error) throw reqRes.error;

        const mappedSelf = (stuRes.data || []).map(fromDbStudentRow);
        const selfRow = mappedSelf[0] || user;
        let mappedStaff = (proctorRes.data || []).map(fromDbStaffRow);
        if (mappedStaff.length === 0 && selfRow.proctorId) {
          const { data: extraProc } = await supabase
            .from('staff')
            .select('*')
            .eq('id', selfRow.proctorId)
            .limit(1);
          if (extraProc) mappedStaff = extraProc.map(fromDbStaffRow);
        }

        setState((prev) => ({
          ...prev,
          students: selfRow.id ? [selfRow] : prev.students,
          staff: mappedStaff.length > 0 ? mappedStaff : prev.staff,
          rideRequests: (reqRes.data || []).map(fromDbRideRequestRow),
          gatePasses: (passRes.data || []).map(fromDbGatePassRow),
          users: {
            ...prev.users,
            student: selfRow,
          },
        }));
        setSupabaseStatus('connected');
        return;
      }

      // 3. PROCTOR VIEW: only assigned proctorees, their gate passes, and this proctor's alerts
      if (role === 'proctor') {
        const proctorId = user.id;
        const staffCode = user.staffId || proctorId;
        const [stuRes, notifRes, selfRes] = await Promise.all([
          supabase
            .from('students')
            .select('*')
            .or(`proctor_id.eq.${proctorId},proctor_id.eq.${staffCode}`)
            .order('usn', { ascending: true })
            .limit(500),
          supabase
            .from('proctor_notifications')
            .select('*')
            .or(`staff_id.eq.${proctorId},staff_id.eq.${staffCode}`)
            .order('created_at', { ascending: false })
            .limit(200),
          supabase.from('staff').select('*').eq('id', proctorId).limit(1),
        ]);

        if (stuRes.error) throw stuRes.error;
        const mappedStudents = (stuRes.data || []).map(fromDbStudentRow);
        const assignedUsns = mappedStudents.map((s) => s.usn).filter(Boolean).slice(0, 200);
        let mappedPasses = [];
        if (assignedUsns.length > 0) {
          const { data: passRows, error: passErr } = await supabase
            .from('gate_passes')
            .select('*')
            .in('usn', assignedUsns)
            .order('requested_at', { ascending: false })
            .limit(300);
          if (!passErr && passRows) mappedPasses = passRows.map(fromDbGatePassRow);
        }

        const refreshedSelf = selfRes.data?.[0] ? fromDbStaffRow(selfRes.data[0]) : user;
        setState((prev) => ({
          ...prev,
          students: mappedStudents,
          proctorNotifications: (notifRes.data || []).map(fromDbProctorNotificationRow),
          gatePasses: mappedPasses,
          users: {
            ...prev.users,
            proctor: refreshedSelf,
          },
        }));
        setSupabaseStatus('connected');
        return;
      }

      // 4. WARDEN VIEW: only Hosteller passes & recent hosteller profiles (bounded)
      if (role === 'warden') {
        const scopeGender = user.genderScope === 'Female' ? 'Female' : 'Male';
        const [passRes, stuRes] = await Promise.all([
          supabase
            .from('gate_passes')
            .select('*')
            .eq('student_residence_type', 'Hosteller')
            .order('requested_at', { ascending: false })
            .limit(400),
          supabase
            .from('students')
            .select('*')
            .eq('residence_type', 'Hosteller')
            .eq('gender', scopeGender)
            .order('usn', { ascending: true })
            .limit(500),
        ]);

        if (passRes.error) throw passRes.error;
        if (stuRes.error) throw stuRes.error;

        setState((prev) => ({
          ...prev,
          students: (stuRes.data || []).map(fromDbStudentRow),
          gatePasses: (passRes.data || []).map(fromDbGatePassRow),
        }));
        setSupabaseStatus('connected');
        return;
      }

      // 5. SECURITY VIEW: recent/active gate passes + recent email audit logs (individual students/proctors resolved on scan)
      if (role === 'security') {
        const [passRes, smsRes] = await Promise.all([
          supabase
            .from('gate_passes')
            .select('*')
            .order('requested_at', { ascending: false })
            .limit(400),
          supabase
            .from('parent_sms_logs')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(150),
        ]);

        if (passRes.error) throw passRes.error;
        setState((prev) => ({
          ...prev,
          gatePasses: (passRes.data || []).map(fromDbGatePassRow),
          parentSmsLogs: (smsRes.data || []).map(fromDbParentSmsLogRow),
        }));
        setSupabaseStatus('connected');
        return;
      }

      // 6. ADMIN VIEW: bounded slices (max 500 rows per heavy table) + exact DB totals for 100k+ KPIs
      const [
        stuRes,
        wrdRes,
        secRes,
        admRes,
        stfRes,
        asgnRes,
        notifRes,
        smsRes,
        reqRes,
        passRes,
        stuCountRes,
        passCountRes,
        openRideCountRes,
      ] = await Promise.all([
        supabase.from('students').select('*').order('usn', { ascending: true }).limit(500),
        supabase.from('wardens').select('*').order('warden_id', { ascending: true }).limit(100),
        supabase.from('security_personnel').select('*').order('badge_id', { ascending: true }).limit(100),
        supabase.from('admins').select('*').order('admin_id', { ascending: true }).limit(100),
        supabase.from('staff').select('*').order('staff_id', { ascending: true }).limit(300),
        supabase.from('student_proctor_assignments').select('*').order('assigned_at', { ascending: false }).limit(500),
        supabase.from('proctor_notifications').select('*').order('created_at', { ascending: false }).limit(250),
        supabase.from('parent_sms_logs').select('*').order('created_at', { ascending: false }).limit(200),
        supabase.from('ride_requests').select('*').order('created_at', { ascending: false }).limit(300),
        supabase.from('gate_passes').select('*').order('requested_at', { ascending: false }).limit(500),
        supabase.from('students').select('id', { count: 'exact', head: true }),
        supabase.from('gate_passes').select('id', { count: 'exact', head: true }),
        supabase.from('ride_requests').select('id', { count: 'exact', head: true }).eq('status', 'OPEN'),
      ]);

      if (stuRes.error) throw stuRes.error;
      if (wrdRes.error) throw wrdRes.error;
      if (secRes.error) throw secRes.error;
      if (admRes.error) throw admRes.error;
      if (stfRes.error) console.warn('Staff fetch warn:', stfRes.error.message);
      if (asgnRes.error) console.warn('Assignments fetch warn:', asgnRes.error.message);
      if (notifRes.error) console.warn('Proctor notif fetch warn:', notifRes.error.message);
      if (smsRes.error) console.warn('Parent SMS logs fetch warn:', smsRes.error.message);
      if (reqRes.error) throw reqRes.error;
      if (passRes.error) throw passRes.error;

      setDbCounts({
        students: typeof stuCountRes.count === 'number' ? stuCountRes.count : null,
        gatePasses: typeof passCountRes.count === 'number' ? passCountRes.count : null,
        openRides: typeof openRideCountRes.count === 'number' ? openRideCountRes.count : null,
        staff: Array.isArray(stfRes.data) ? stfRes.data.length : null,
      });

      setState((prev) => {
        const mappedStudents = (stuRes.data || []).map(fromDbStudentRow);
        const mappedWardens = (wrdRes.data || []).map(fromDbWardenRow);
        const mappedSecurity = (secRes.data || []).map(fromDbSecurityRow);
        const mappedAdmins = (admRes.data || []).map(fromDbAdminRow);
        const mappedStaff = (stfRes.data || []).map(fromDbStaffRow);
        const mappedAssignments = (asgnRes.data || []).map(fromDbAssignmentRow);
        const mappedProctorNotifs = (notifRes.data || []).map(fromDbProctorNotificationRow);
        const mappedParentSmsLogs = (smsRes.data || []).map(fromDbParentSmsLogRow);

        return {
          ...prev,
          students: mappedStudents,
          wardens: mappedWardens,
          securityPersonnel: mappedSecurity,
          admins: mappedAdmins,
          staff: mappedStaff,
          proctorAssignments: mappedAssignments,
          proctorNotifications: mappedProctorNotifs,
          parentSmsLogs: mappedParentSmsLogs,
          rideRequests: (reqRes.data || []).map(fromDbRideRequestRow),
          gatePasses: (passRes.data || []).map(fromDbGatePassRow),
        };
      });
      setIsOnline(true);
      setSupabaseStatus('connected');
    } catch (err) {
      console.warn('Supabase sync failed:', err?.message);
      setSupabaseStatus('error');
      const msg = String(err?.message || '').toLowerCase();
      if (
        (typeof navigator !== 'undefined' && !navigator.onLine) ||
        msg.includes('failed to fetch') ||
        msg.includes('network') ||
        msg.includes('load failed')
      ) {
        setIsOnline(false);
      }
    }
  }, []);

  // On-demand server-side search across 100k+ students without pulling full table into memory
  const searchStudentsInSupabase = useCallback(async ({ search = '', gender = 'ALL', department = 'ALL', limit = 200 } = {}) => {
    if (!supabase) return null;
    try {
      let query = supabase.from('students').select('*').order('usn', { ascending: true }).limit(limit);
      if (gender && gender !== 'ALL') query = query.eq('gender', gender);
      if (department && department !== 'ALL') query = query.eq('department', department);
      const q = String(search || '').trim();
      if (q) {
        const safe = q.replace(/[,()]/g, '');
        query = query.or(`usn.ilike.%${safe}%,name.ilike.%${safe}%,email.ilike.%${safe}%,phone.ilike.%${safe}%`);
      }
      const { data, error } = await query;
      if (error) throw error;
      return (data || []).map(fromDbStudentRow);
    } catch (err) {
      console.warn('Server student search warn:', err?.message);
      return null;
    }
  }, []);

  useEffect(() => {
    if (isSupabaseConfigured) {
      syncStudentsFromSupabase();
    }
  }, [syncStudentsFromSupabase]);

  const currentUser = state.users[state.activeRole] || {
    id: '',
    name: '',
    usn: '',
    email: '',
    department: '',
    phone: '',
    gender: 'Male',
    vehicleType: 'None',
    vehicleModel: '',
    avatarColor: 'from-indigo-500 to-violet-600',
  };

  // --- STUDENT DATABASE TABLE CRUD (Supabase Live Sync) ---
  const addStudentRow = useCallback(
    async (row) => {
      const usn = String(row.usn || '').trim().toUpperCase();
      const gender = row.gender === 'Female' ? 'Female' : 'Male';
      const firstWord =
        (row.name || 'student').split(' ')[0].toLowerCase().replace(/[^a-z0-9]/g, '') || 'student';

      const newStudent = {
        id: `stu-${usn.toLowerCase()}`,
        role: 'student',
        usn,
        name: row.name.trim(),
        gender,
        department: row.department || 'MCA (Computer Applications)',
        semester: row.semester || '3rd Sem',
        email: row.email?.trim() || `${firstWord}.${usn.toLowerCase()}@bitm.edu.in`,
        password: row.password?.trim() || 'bitm@123',
        phone: row.phone?.trim() || '',
        parentEmail: row.parentEmail?.trim().toLowerCase() || getDemoParentEmail(usn),
        parentPhone: row.parentPhone?.trim() || '',
        vehicleType: row.vehicleType || 'None',
        vehicleModel: row.vehicleModel?.trim() || '',
        residenceType:
          row.residenceType || ((row.vehicleType || 'None') === 'None' ? 'Hosteller' : 'Day Scholar'),
        avatarColor:
          gender === 'Female' ? 'from-pink-500 to-rose-600' : 'from-indigo-500 to-violet-600',
      };

      setState((prev) => {
        const existsIdx = prev.students.findIndex((s) => s.usn.toUpperCase() === usn);
        const students =
          existsIdx >= 0
            ? prev.students.map((s, i) => (i === existsIdx ? { ...s, ...newStudent, id: s.id } : s))
            : [newStudent, ...prev.students];
        return { ...prev, students };
      });

      if (supabase) {
        const dbRow = toDbStudentRow(newStudent);
        let { error } = await supabase
          .from('students')
          .upsert(dbRow, { onConflict: 'usn' });
        if (error && String(error.message || '').includes('parent_email')) {
          const { parent_email: _omit, ...fallbackRow } = dbRow;
          ({ error } = await supabase.from('students').upsert(fallbackRow, { onConflict: 'usn' }));
        }
        if (error) {
          addToast('Supabase Sync Error', error.message, 'error');
          return newStudent;
        }
      }
      addToast(
        'Row Inserted to Supabase',
        `${newStudent.name} (${newStudent.usn}) saved in public.students.`,
        'success'
      );
      return newStudent;
    },
    [addToast]
  );

  const updateStudentRow = useCallback(
    async (studentId, updates) => {
      const gender =
        updates.gender !== undefined ? (updates.gender === 'Female' ? 'Female' : 'Male') : undefined;
      let updatedObj = null;

      setState((prev) => {
        const students = prev.students.map((s) => {
          if (s.id !== studentId) return s;
          const nextGender = gender || s.gender;
          updatedObj = {
            ...s,
            ...updates,
            usn: updates.usn ? String(updates.usn).toUpperCase() : s.usn,
            gender: nextGender,
            avatarColor:
              nextGender === 'Female'
                ? 'from-pink-500 to-rose-600'
                : 'from-indigo-500 to-violet-600',
          };
          return updatedObj;
        });

        const activeStudentUpdated =
          prev.users.student?.id === studentId && updatedObj ? updatedObj : prev.users.student;

        return {
          ...prev,
          students,
          users: {
            ...prev.users,
            student: activeStudentUpdated,
          },
        };
      });

      if (supabase && updatedObj) {
        const dbRow = toDbStudentRow(updatedObj);
        let { error } = await supabase
          .from('students')
          .upsert(dbRow, { onConflict: 'id' });
        if (error && String(error.message || '').includes('parent_email')) {
          const { parent_email: _omit, ...fallbackRow } = dbRow;
          ({ error } = await supabase.from('students').upsert(fallbackRow, { onConflict: 'id' }));
        }
        if (error) {
          addToast('Supabase Update Error', error.message, 'error');
          return;
        }
      }
      addToast('Row Updated', 'Student database record synced with Supabase.', 'success');
    },
    [addToast]
  );

  const deleteStudentRows = useCallback(
    async (ids = []) => {
      if (!ids.length) return;
      const idSet = new Set(ids);
      setState((prev) => ({
        ...prev,
        students: prev.students.filter((s) => !idSet.has(s.id)),
      }));
      if (supabase) {
        const { error } = await supabase.from('students').delete().in('id', ids);
        if (error) {
          addToast('Supabase Delete Error', error.message, 'error');
          return;
        }
      }
      addToast('Rows Deleted', `Removed ${ids.length} row(s) from public.students.`, 'warning');
    },
    [addToast]
  );

  const importStudentsBulk = useCallback(
    async (incomingRows = [], mode = 'merge') => {
      if (!incomingRows.length) {
        addToast('Empty CSV', 'No valid student rows found in file.', 'error');
        return;
      }

      setState((prev) => {
        if (mode === 'replace') {
          return { ...prev, students: incomingRows };
        }
        const byUsn = new Map(prev.students.map((s) => [s.usn.toUpperCase(), s]));
        incomingRows.forEach((r) => {
          const key = r.usn.toUpperCase();
          const existing = byUsn.get(key);
          byUsn.set(key, existing ? { ...existing, ...r, id: existing.id } : r);
        });
        return { ...prev, students: Array.from(byUsn.values()) };
      });

      if (supabase) {
        const { error } = await supabase
          .from('students')
          .upsert(incomingRows.map(toDbStudentRow), { onConflict: 'usn' });
        if (error) {
          addToast('Supabase Import Error', error.message, 'error');
          return;
        }
      }
      addToast(
        'CSV Synced to Supabase!',
        `${incomingRows.length} student row(s) uploaded to public.students.`,
        'success'
      );
    },
    [addToast]
  );

  const loginAsStudentRow = useCallback(
    (student) => {
      if (!student) return;
      setState((prev) => ({
        ...prev,
        isAuthenticated: true,
        activeRole: 'student',
        users: {
          ...prev.users,
          student,
        },
      }));
      setActiveTab('dashboard');
      addToast(
        `Signed in as ${student.name}`,
        `${student.usn} • ${student.gender === 'Female' ? 'Girls ↔ Girls' : 'Boys ↔ Boys'} Safe Pool`,
        'success'
      );
    },
    [addToast]
  );

  // --- LIVE SUPABASE CREDENTIAL AUTHENTICATION ---
  const loginWithCredentials = useCallback(
    async ({ email, password, role = 'student' }) => {
      const raw = email.trim();
      const normalized = raw.toLowerCase();
      const upper = raw.toUpperCase();
      const pwd = String(password || '');

      if (!raw || !pwd) {
        return { ok: false, error: 'Please enter both your ID/Email and password.' };
      }

      const syncAuthBridge = async (bridgeRole) => {
        if (!supabase) return;
        try {
          const { data: sessData } = await supabase.functions.invoke('ride-session', {
            body: { role: bridgeRole, identifier: raw, password: pwd },
          });
          if (sessData?.ok && sessData?.access_token && sessData?.refresh_token) {
            await supabase.auth.setSession({
              access_token: sessData.access_token,
              refresh_token: sessData.refresh_token,
            });
          }
        } catch (bridgeErr) {
          console.warn('Ride session bridge warn:', bridgeErr);
        }
      };

      // 0. PROCTOR / STAFF LOGIN (public.staff)
      if (isSupabaseConfigured && typeof navigator !== 'undefined' && !navigator.onLine) {
        setIsOnline(false);
        return { ok: false, error: 'No internet connection. Connect to Wi-Fi or mobile data to sign in.' };
      }

      if (role === 'proctor' || role === 'staff') {
        let proctorUser = null;
        let netError = null;
        if (supabase) {
          try {
            const { data, error } = await supabase
              .from('staff')
              .select('*')
              .or(`staff_id.eq.${upper},email.ilike.${normalized}`)
              .limit(1);
            if (error) netError = error;
            else if (data && data.length > 0) proctorUser = fromDbStaffRow(data[0]);
          } catch (err) {
            netError = err;
          }
        }
        if (netError && isSupabaseConfigured) {
          setIsOnline(false);
          return {
            ok: false,
            error: 'Cannot reach BITM Cloud right now. Check your internet connection and retry.',
          };
        }
        if (!proctorUser && !isSupabaseConfigured) {
          proctorUser = (state.staff || []).find(
            (st) => st.staffId?.toLowerCase() === normalized || st.email?.toLowerCase() === normalized
          );
        }
        if (!proctorUser || proctorUser.password !== pwd) {
          return {
            ok: false,
            error: 'Invalid credentials. Please check your Staff ID/Email and password.',
          };
        }
        setState((prev) => ({
          ...prev,
          isAuthenticated: true,
          activeRole: 'proctor',
          users: { ...prev.users, proctor: proctorUser },
        }));
        setActiveTab('proctor');
        await syncAuthBridge('proctor');
        syncStudentsFromSupabase('proctor', proctorUser);
        addToast(
          `Welcome, ${proctorUser.name}`,
          `${proctorUser.staffId} • ${proctorUser.designation} (${proctorUser.department})`,
          'success'
        );
        return { ok: true, user: proctorUser };
      }

      // 1. WARDEN LOGIN (public.wardens)
      if (role === 'warden') {
        let wardenUser = null;
        let netError = null;
        if (supabase) {
          try {
            const { data, error } = await supabase
              .from('wardens')
              .select('*')
              .or(`warden_id.eq.${upper},email.ilike.${normalized}`)
              .limit(1);
            if (error) netError = error;
            else if (data && data.length > 0) wardenUser = fromDbWardenRow(data[0]);
          } catch (err) {
            netError = err;
          }
        }
        if (netError && isSupabaseConfigured) {
          setIsOnline(false);
          return {
            ok: false,
            error: 'Cannot reach BITM Cloud right now. Check your internet connection and retry.',
          };
        }
        if (!wardenUser && !isSupabaseConfigured) {
          wardenUser = (state.wardens || []).find(
            (w) => w.wardenId?.toLowerCase() === normalized || w.email?.toLowerCase() === normalized
          );
        }
        if (!wardenUser || wardenUser.password !== pwd) {
          return {
            ok: false,
            error: 'Invalid credentials. Please check your Warden ID/Email and password.',
          };
        }
        setState((prev) => ({
          ...prev,
          isAuthenticated: true,
          activeRole: 'warden',
          users: { ...prev.users, warden: wardenUser },
        }));
        setActiveTab('warden');
        syncStudentsFromSupabase('warden', wardenUser);
        addToast(
          `Welcome, ${wardenUser.name}`,
          `${wardenUser.wardenId} • ${wardenUser.hostelAssigned}`,
          'success'
        );
        return { ok: true, user: wardenUser };
      }

      // 1. SECURITY LOGIN (public.security_personnel)
      if (role === 'security') {
        let guard = null;
        let netError = null;
        if (supabase) {
          try {
            const { data, error } = await supabase
              .from('security_personnel')
              .select('*')
              .or(`badge_id.eq.${upper},email.ilike.${normalized}`)
              .limit(1);
            if (error) netError = error;
            else if (data && data.length > 0) guard = fromDbSecurityRow(data[0]);
          } catch (err) {
            netError = err;
          }
        }
        if (netError && isSupabaseConfigured) {
          setIsOnline(false);
          return {
            ok: false,
            error: 'Cannot reach BITM Cloud right now. Check your internet connection and retry.',
          };
        }
        if (!guard && !isSupabaseConfigured) {
          guard = (state.securityPersonnel || []).find(
            (g) => g.badgeId?.toLowerCase() === normalized || g.email?.toLowerCase() === normalized
          );
        }
        if (!guard || guard.password !== pwd) {
          return {
            ok: false,
            error: 'Invalid credentials. Please check your Badge ID/Email and password.',
          };
        }
        setState((prev) => ({
          ...prev,
          isAuthenticated: true,
          activeRole: 'security',
          users: { ...prev.users, security: guard },
        }));
        setActiveTab('security');
        await syncAuthBridge('security');
        syncStudentsFromSupabase('security', guard);
        addToast(
          `Welcome, ${guard.name}`,
          `${guard.badgeId} • ${guard.gateAssigned} (${guard.shift})`,
          'success'
        );
        return { ok: true, user: guard };
      }

      // 2. ADMIN LOGIN (public.admins)
      if (role === 'admin') {
        let adminUser = null;
        let netError = null;
        if (supabase) {
          try {
            const { data, error } = await supabase
              .from('admins')
              .select('*')
              .or(`admin_id.eq.${upper},email.ilike.${normalized}`)
              .limit(1);
            if (error) netError = error;
            else if (data && data.length > 0) adminUser = fromDbAdminRow(data[0]);
          } catch (err) {
            netError = err;
          }
        }
        if (netError && isSupabaseConfigured) {
          setIsOnline(false);
          return {
            ok: false,
            error: 'Cannot reach BITM Cloud right now. Check your internet connection and retry.',
          };
        }
        if (!adminUser && !isSupabaseConfigured) {
          adminUser = (state.admins || []).find(
            (a) => a.adminId?.toLowerCase() === normalized || a.email?.toLowerCase() === normalized
          );
        }
        if (!adminUser || adminUser.password !== pwd) {
          return {
            ok: false,
            error: 'Invalid credentials. Please check your Admin ID/Email and password.',
          };
        }
        setState((prev) => ({
          ...prev,
          isAuthenticated: true,
          activeRole: 'admin',
          users: { ...prev.users, admin: adminUser },
        }));
        setActiveTab('admin');
        await syncAuthBridge('admin');
        syncStudentsFromSupabase('admin', adminUser);
        addToast(
          `Welcome, ${adminUser.name}`,
          `${adminUser.adminId} • ${adminUser.designation}`,
          'success'
        );
        return { ok: true, user: adminUser };
      }

      // 3. STUDENT LOGIN (public.students — verifies USN/Email + Password & detects Boy/Girl)
      let foundStudent = null;
      let studentNetError = null;
      if (supabase) {
        try {
          const { data, error } = await supabase
            .from('students')
            .select('*')
            .or(`usn.eq.${upper},email.ilike.${normalized}`)
            .limit(1);

          if (error) {
            studentNetError = error;
          } else if (data && data.length > 0) {
            foundStudent = fromDbStudentRow(data[0]);
          }
        } catch (err) {
          studentNetError = err;
        }
      }

      if (studentNetError && isSupabaseConfigured) {
        setIsOnline(false);
        return {
          ok: false,
          error: 'Cannot reach BITM Cloud right now. Check your internet connection and retry.',
        };
      }

      if (!foundStudent && !isSupabaseConfigured) {
        foundStudent = state.students.find(
          (s) => s.email.toLowerCase() === normalized || s.usn.toLowerCase() === normalized
        );
      }

      const expectedPwd = foundStudent?.password || 'bitm@123';
      if (!foundStudent || expectedPwd !== pwd) {
        return {
          ok: false,
          error: 'Invalid credentials. Please check your USN/Email and password.',
        };
      }

      setState((prev) => ({
        ...prev,
        isAuthenticated: true,
        activeRole: 'student',
        users: {
          ...prev.users,
          student: foundStudent,
        },
      }));
      setActiveTab('dashboard');
      await syncAuthBridge('student');
      syncStudentsFromSupabase('student', foundStudent);
      const isGirl = foundStudent.gender === 'Female';
      addToast(
        `Welcome, ${foundStudent.name}`,
        `${foundStudent.usn} • ${isGirl ? 'Girls ↔ Girls' : 'Boys ↔ Boys'} Safe Ride Pool`,
        'success'
      );
      return { ok: true, student: foundStudent };
    },
    [addToast, state.students, state.wardens, state.securityPersonnel, state.admins, syncStudentsFromSupabase]
  );

  const registerStudent = useCallback(
    async (formData) => {
      const gender = formData.gender === 'Female' ? 'Female' : 'Male';
      const usn = formData.usn.trim().toUpperCase();
      const newStudent = {
        id: `stu-${usn.toLowerCase()}`,
        role: 'student',
        name: formData.name.trim(),
        email: formData.email.trim(),
        password: formData.password?.trim() || 'bitm@123',
        usn,
        gender,
        department: formData.department,
        semester: '3rd Sem',
        phone: formData.phone.trim(),
        vehicleType: formData.vehicleType || 'None',
        vehicleModel: formData.vehicleModel?.trim() || '',
        residenceType: (formData.vehicleType || 'None') === 'None' ? 'Hosteller' : 'Day Scholar',
        avatarColor:
          gender === 'Female' ? 'from-pink-500 to-rose-600' : 'from-indigo-500 to-violet-600',
      };

      if (supabase) {
        const dbRow = toDbStudentRow(newStudent);
        let { error } = await supabase
          .from('students')
          .upsert(dbRow, { onConflict: 'usn' });
        if (error && String(error.message || '').includes('parent_email')) {
          const { parent_email: _omit, ...fallbackRow } = dbRow;
          ({ error } = await supabase.from('students').upsert(fallbackRow, { onConflict: 'usn' }));
        }
        if (error) {
          addToast('Registration Error', error.message, 'error');
          return;
        }
      }

      setState((prev) => {
        const exists = prev.students.some((s) => s.usn.toUpperCase() === usn);
        const students = exists
          ? prev.students.map((s) => (s.usn.toUpperCase() === usn ? { ...s, ...newStudent, id: s.id } : s))
          : [newStudent, ...prev.students];
        return {
          ...prev,
          isAuthenticated: true,
          activeRole: 'student',
          students,
          users: {
            ...prev.users,
            student: newStudent,
          },
        };
      });

      setActiveTab('dashboard');
      addToast(
        'Account Created & Synced to Supabase',
        `Welcome ${formData.name}! ${gender === 'Female' ? 'Girls-only' : 'Boys-only'} ride safety enabled.`,
        'success'
      );
    },
    [addToast]
  );

  const logout = useCallback(() => {
    supabase?.auth?.signOut().catch(() => {});
    setState((prev) => ({
      ...prev,
      isAuthenticated: false,
      users: { student: null, warden: null, security: null, admin: null, proctor: null },
    }));
    addToast('Signed Out', 'You have been signed out safely.', 'info');
  }, [addToast]);

  const updateProfile = useCallback(
    async (updates) => {
      if (state.activeRole === 'student') {
        addToast(
          'Profile Locked',
          'Student profile details are managed by BITM Administration and cannot be changed.',
          'warning'
        );
        return;
      }
      let updatedStudent = null;
      setState((prev) => {
        const activeUser = prev.users[prev.activeRole];
        if (!activeUser) return prev;
        const updatedUser = {
          ...activeUser,
          ...updates,
        };
        return {
          ...prev,
          users: {
            ...prev.users,
            [prev.activeRole]: updatedUser,
          },
        };
      });
      if (supabase && updatedStudent) {
        await supabase.from('students').upsert(toDbStudentRow(updatedStudent), { onConflict: 'id' });
      }
      addToast('Profile Updated', 'Synced with Supabase.', 'success');
    },
    [state.activeRole, addToast]
  );

  const updateGuardianContact = useCallback(
    async ({ parentEmail, parentPhone }) => {
      if (state.activeRole !== 'student' || !state.users.student) {
        return { ok: false, error: 'Guardian contact is only applicable to student accounts.' };
      }

      const cleanEmail = String(parentEmail || '').trim().toLowerCase();
      const cleanPhone = String(parentPhone || '').replace(/[^0-9]/g, '').slice(-10);

      if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return { ok: false, error: 'Please enter a valid parent email address.' };
      }
      if (cleanPhone && cleanPhone.length !== 10) {
        return { ok: false, error: 'Please enter a valid 10-digit parent mobile number.' };
      }

      const currentStudent = state.users.student;
      const updatedStudent = {
        ...currentStudent,
        parentEmail: cleanEmail || currentStudent.parentEmail,
        parentPhone: cleanPhone || currentStudent.parentPhone,
      };

      if (supabase && updatedStudent.id) {
        let { error } = await supabase
          .from('students')
          .update({
            parent_email: updatedStudent.parentEmail || '',
            parent_phone: updatedStudent.parentPhone || '',
          })
          .eq('id', updatedStudent.id);

        if (error && String(error.message || '').includes('parent_email')) {
          ({ error } = await supabase
            .from('students')
            .update({ parent_phone: updatedStudent.parentPhone || '' })
            .eq('id', updatedStudent.id));
        }

        if (error) {
          addToast('Update Error', error.message, 'error');
          return { ok: false, error: error.message };
        }
      }

      setState((prev) => ({
        ...prev,
        students: prev.students.map((s) => (s.id === updatedStudent.id ? updatedStudent : s)),
        users: {
          ...prev.users,
          student: updatedStudent,
        },
      }));

      addToast('Alert Contact Updated', 'Parent exit alert details saved cleanly.', 'success');
      return { ok: true };
    },
    [state.activeRole, state.users.student, addToast]
  );

  const ROLE_PASSWORD_META = {
    student: { table: 'students', listKey: 'students' },
    proctor: { table: 'staff', listKey: 'staff' },
    warden: { table: 'wardens', listKey: 'wardens' },
    security: { table: 'security_personnel', listKey: 'securityPersonnel' },
    admin: { table: 'admins', listKey: 'admins' },
  };

  const changePassword = useCallback(
    async ({ currentPassword, newPassword }) => {
      const role = state.activeRole;
      const activeUser = state.users[role];
      const meta = ROLE_PASSWORD_META[role];

      if (!activeUser || !meta) {
        return { ok: false, error: 'Unable to determine active user account.' };
      }

      const curPwd = String(currentPassword || '');
      const nextPwd = String(newPassword || '').trim();
      const expectedPwd = activeUser.password || (role === 'student' ? 'bitm@123' : '');

      if (!curPwd || !nextPwd) {
        return { ok: false, error: 'Please fill in both current and new passwords.' };
      }
      if (curPwd !== expectedPwd) {
        return { ok: false, error: 'Current password is incorrect.' };
      }
      if (nextPwd.length < 4) {
        return { ok: false, error: 'New password must be at least 4 characters.' };
      }
      if (nextPwd === curPwd) {
        return { ok: false, error: 'New password must be different from your current password.' };
      }

      if (supabase && activeUser.id) {
        const { error } = await supabase
          .from(meta.table)
          .update({ password: nextPwd })
          .eq('id', activeUser.id);
        if (error) {
          addToast('Password Update Error', error.message, 'error');
          return { ok: false, error: error.message };
        }
      }

      setState((prev) => ({
        ...prev,
        [meta.listKey]: (prev[meta.listKey] || []).map((item) =>
          item.id === activeUser.id ? { ...item, password: nextPwd } : item
        ),
        users: {
          ...prev.users,
          [role]: { ...activeUser, password: nextPwd },
        },
      }));

      addToast(
        'Password Updated',
        'Your password has been changed and synced to Supabase.',
        'success'
      );
      return { ok: true };
    },
    [state.activeRole, state.users, addToast]
  );

  const ensureOnline = useCallback(() => {
    if (!isSupabaseConfigured) return true;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOnline(false);
      addToast(
        'No Internet Connection',
        'Connect to Wi-Fi or mobile data to sync changes with BITM Cloud.',
        'error'
      );
      return false;
    }
    return true;
  }, [addToast]);

  const retryConnection = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOnline(false);
      addToast('Still Offline', 'Please turn on Wi-Fi or mobile data and try again.', 'warning');
      return false;
    }
    if (!supabase) {
      setIsOnline(true);
      return true;
    }
    try {
      const { error } = await supabase
        .from('students')
        .select('id', { count: 'exact', head: true });
      if (error) throw error;
      setIsOnline(true);
      setSupabaseStatus('connected');
      await syncStudentsFromSupabase();
      addToast('Back Online', 'Connected to BITM Cloud successfully.', 'success');
      return true;
    } catch {
      setIsOnline(false);
      setSupabaseStatus('error');
      addToast('Connection Unavailable', 'Unable to reach BITM Cloud servers.', 'error');
      return false;
    }
  }, [addToast, syncStudentsFromSupabase]);

  // --- MODULE 1: REQUEST-ONLY SAME-GENDER RIDE POOLING ---
  const createRideRequest = useCallback(
    async (reqData) => {
      if (!ensureOnline()) return null;
      const student = state.users.student;
      if (!student) return null;

      // Enforce Proctor-approved Face ID enrollment before issuing a gate pass
      let effectiveFaceStatus = student.faceStatus || 'UNENROLLED';
      if (supabase && effectiveFaceStatus !== 'APPROVED') {
        try {
          const { data: stuRow } = await supabase
            .from('students')
            .select('face_status, face_consent_at, id_card_photo_url')
            .eq('id', student.id)
            .maybeSingle();
          if (stuRow?.face_status) {
            effectiveFaceStatus = stuRow.face_status;
            setState((prev) => ({
              ...prev,
              users: {
                ...prev.users,
                student: prev.users.student
                  ? {
                      ...prev.users.student,
                      faceStatus: stuRow.face_status,
                      faceConsentAt: stuRow.face_consent_at || prev.users.student.faceConsentAt,
                      idCardPhotoUrl: stuRow.id_card_photo_url || prev.users.student.idCardPhotoUrl,
                    }
                  : prev.users.student,
              },
            }));
          }
        } catch {
          // ignore live refresh error
        }
      }

      if (supabase && effectiveFaceStatus !== 'APPROVED') {
        const msg =
          effectiveFaceStatus === 'PENDING_APPROVAL'
            ? 'Your Face ID enrollment is waiting for Proctor approval.'
            : 'Enroll your Face ID and get Proctor approval before creating a gate pass.';
        addToast('Face ID Approval Required', msg, 'warning');
        return null;
      }
      const sourceText = reqData.source.trim();
      const destText = reqData.destination.trim();
      const sCoords =
        Array.isArray(reqData.sourceCoords) && reqData.sourceCoords.length === 2
          ? reqData.sourceCoords
          : getLocationCoords(sourceText);
      const dCoords =
        Array.isArray(reqData.destinationCoords) && reqData.destinationCoords.length === 2
          ? reqData.destinationCoords
          : getLocationCoords(destText);

      const newReq = {
        id: `rreq-${Date.now()}`,
        requesterId: student.id,
        requesterName: student.name,
        requesterUsn: student.usn,
        requesterDept: student.department.split(' ')[0],
        requesterPhone: student.phone,
        requesterGender: student.gender || 'Male',
        source: sourceText,
        destination: destText,
        pickupLabel: reqData.pickupLabel || sourceText,
        destLabel: reqData.destLabel || destText,
        pickupLat: sCoords[0],
        pickupLng: sCoords[1],
        destLat: dCoords[0],
        destLng: dCoords[1],
        riderLat: null,
        riderLng: null,
        sourceCoords: sCoords,
        destinationCoords: dCoords,
        date: reqData.date || getTodayISO(),
        time: reqData.time,
        vehiclePreference: reqData.vehiclePreference || 'Any',
        seatsNeeded: Math.max(1, Math.min(3, Number(reqData.seatsNeeded) || 1)),
        notes: reqData.notes?.trim() || '',
        status: 'OPEN',
        acceptedBy: null,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        rideRequests: [newReq, ...prev.rideRequests],
      }));
      if (supabase) {
        const { error } = await supabase.from('ride_requests').insert(toDbRideRequestRow(newReq));
        if (error) {
          console.warn('Ride request full insert fallback:', error.message);
          await supabase.from('ride_requests').insert(toDbRideRequestCoreRow(newReq));
        }
      }
      const poolLabel =
        newReq.requesterGender === 'Female' ? 'verified girl riders' : 'verified boy riders';
      addToast('Ride Request Posted!', `Visible only to ${poolLabel} on BITM RIDEX.`, 'success');
      pushNotification(
        'admin',
        'New Ride Request',
        `${student.name} (${student.usn}) requested a ${newReq.requesterGender === 'Female' ? 'Girls-only' : 'Boys-only'} ride to ${newReq.destination}.`,
        'info'
      );
      return newReq;
    },
    [state.users.student, addToast, pushNotification, ensureOnline]
  );

  const refreshStudentFaceStatus = useCallback(async () => {
    const student = state.users.student;
    if (!student || !supabase) return null;
    try {
      const { data: row } = await supabase
        .from('students')
        .select('face_status, face_consent_at, id_card_photo_url')
        .eq('id', student.id)
        .maybeSingle();
      if (!row) return null;
      setState((prev) => ({
        ...prev,
        users: {
          ...prev.users,
          student: prev.users.student
            ? {
                ...prev.users.student,
                faceStatus: row.face_status || prev.users.student.faceStatus || 'UNENROLLED',
                faceConsentAt: row.face_consent_at || prev.users.student.faceConsentAt || null,
                idCardPhotoUrl: row.id_card_photo_url || prev.users.student.idCardPhotoUrl || '',
              }
            : prev.users.student,
        },
      }));
      return row;
    } catch {
      return null;
    }
  }, [state.users.student]);

  const acceptRideRequest = useCallback(
    async (requestId, riderCoordsInput = null) => {
      if (!ensureOnline()) return null;
      const rider = state.users.student;
      if (!rider) return null;
      const target = state.rideRequests.find((r) => r.id === requestId);
      if (!target) return null;

      if (target.requesterGender !== (rider.gender || 'Male')) {
        addToast(
          'Safety Match Blocked',
          'RIDEX strictly matches Girls ↔ Girls and Boys ↔ Boys for campus safety.',
          'error'
        );
        return null;
      }

      if (target.requesterId === rider.id || target.status !== 'OPEN') return null;

      let riderLat = null;
      let riderLng = null;
      if (Array.isArray(riderCoordsInput) && riderCoordsInput.length === 2) {
        riderLat = Number(riderCoordsInput[0]);
        riderLng = Number(riderCoordsInput[1]);
      } else if (riderCoordsInput && typeof riderCoordsInput.lat === 'number') {
        riderLat = Number(riderCoordsInput.lat);
        riderLng = Number(riderCoordsInput.lng);
      } else {
        try {
          const gps = await getCurrentGpsPosition();
          if (haversineKm([gps.lat, gps.lng], BALLARI_CITY_CENTER) <= 35) {
            riderLat = gps.lat;
            riderLng = gps.lng;
          } else {
            console.warn('Ignored out-of-region coarse IP geolocation for rider:', gps);
          }
        } catch (gpsErr) {
          console.warn('Rider GPS capture fallback:', gpsErr?.message);
        }
      }

      const hasValidRiderGps = Number.isFinite(riderLat) && Number.isFinite(riderLng);
      const acceptedBy = {
        riderId: rider.id,
        riderName: rider.name,
        riderUsn: rider.usn,
        riderPhone: rider.phone,
        riderGender: rider.gender || 'Male',
        vehicleType: rider.vehicleType !== 'None' ? rider.vehicleType : 'Bike',
        vehicleModel: rider.vehicleModel || 'Verified BITM Student Vehicle',
        riderLat: hasValidRiderGps ? riderLat : null,
        riderLng: hasValidRiderGps ? riderLng : null,
        riderCoords: hasValidRiderGps ? [riderLat, riderLng] : null,
        acceptedAt: new Date().toISOString(),
      };

      const updatedReq = {
        ...target,
        status: 'ACCEPTED',
        riderLat: acceptedBy.riderLat,
        riderLng: acceptedBy.riderLng,
        acceptedBy,
      };

      setState((prev) => ({
        ...prev,
        rideRequests: prev.rideRequests.map((r) =>
          r.id === requestId ? updatedReq : r
        ),
      }));

      if (supabase) {
        const { error } = await supabase
          .from('ride_requests')
          .update({
            status: 'ACCEPTED',
            accepted_by: acceptedBy,
            rider_lat: acceptedBy.riderLat,
            rider_lng: acceptedBy.riderLng,
          })
          .eq('id', requestId);
        if (error) {
          console.warn('Ride accept full update fallback:', error.message);
          await supabase
            .from('ride_requests')
            .update({ status: 'ACCEPTED', accepted_by: acceptedBy })
            .eq('id', requestId);
        }
      }

      addToast(
        'Ride Request Accepted!',
        hasValidRiderGps
          ? `GPS captured (${riderLat.toFixed(4)}, ${riderLng.toFixed(4)}). 2-leg route ready.`
          : `You confirmed pickup for ${target.requesterName} (${target.requesterUsn}).`,
        'success'
      );
      pushNotification(
        'student',
        'Ride Accepted',
        `${rider.name} accepted ${target.requesterName}'s ride request to ${target.destination}.`,
        'success',
        {
          targetUserId: target.requesterId,
          targetUsn: target.requesterUsn,
          targetGender: target.requesterGender,
        }
      );
      return updatedReq;
    },
    [state.users.student, state.rideRequests, addToast, pushNotification]
  );

  const releaseOrCancelRideRequest = useCallback(
    async (requestId) => {
      const user = state.users.student;
      if (!user) return;
      const target = state.rideRequests.find((r) => r.id === requestId);
      if (!target) return;

      if (target.requesterId === user.id) {
        setState((prev) => ({
          ...prev,
          rideRequests: prev.rideRequests.filter((r) => r.id !== requestId),
        }));
        if (supabase) {
          await supabase.from('ride_requests').delete().eq('id', requestId);
        }
        addToast('Request Cancelled', 'Your ride request has been removed.', 'info');
      } else if (target.acceptedBy?.riderId === user.id) {
        setState((prev) => ({
          ...prev,
          rideRequests: prev.rideRequests.map((r) =>
            r.id === requestId
              ? { ...r, status: 'OPEN', acceptedBy: null, riderLat: null, riderLng: null }
              : r
          ),
        }));
        if (supabase) {
          const { error } = await supabase
            .from('ride_requests')
            .update({ status: 'OPEN', accepted_by: null, rider_lat: null, rider_lng: null })
            .eq('id', requestId);
          if (error) {
            await supabase
              .from('ride_requests')
              .update({ status: 'OPEN', accepted_by: null })
              .eq('id', requestId);
          }
        }
        addToast('Pickup Released', 'Request is open again for another same-gender rider.', 'warning');
      }
    },
    [state.users.student, state.rideRequests, addToast]
  );

  const completeRideRequest = useCallback(
    async (requestId) => {
      setState((prev) => ({
        ...prev,
        rideRequests: prev.rideRequests.map((r) =>
          r.id === requestId ? { ...r, status: 'COMPLETED' } : r
        ),
      }));
      if (supabase) {
        await supabase.from('ride_requests').update({ status: 'COMPLETED' }).eq('id', requestId);
      }
      addToast('Ride Completed', 'Thanks for sharing a safe ride across Ballari!', 'success');
    },
    [addToast]
  );

  // --- MODULE 2: DIGITAL CAMPUS CHECKOUT ---
  const createGatePass = useCallback(
    async ({ reason, destination, expectedReturnTime, notReturningToday = false, notes, gateCheckpoint }) => {
      if (!ensureOnline()) return null;
      const student = state.users.student;
      if (!student) return null;

      // Enforce Proctor-approved Face ID enrollment before issuing a gate pass
      let effectiveFaceStatus = student.faceStatus || 'UNENROLLED';
      if (supabase && effectiveFaceStatus !== 'APPROVED') {
        try {
          const { data: stuRow } = await supabase
            .from('students')
            .select('face_status, face_consent_at, id_card_photo_url')
            .eq('id', student.id)
            .maybeSingle();
          if (stuRow?.face_status) {
            effectiveFaceStatus = stuRow.face_status;
            setState((prev) => ({
              ...prev,
              users: {
                ...prev.users,
                student: prev.users.student
                  ? {
                      ...prev.users.student,
                      faceStatus: stuRow.face_status,
                      faceConsentAt: stuRow.face_consent_at || prev.users.student.faceConsentAt,
                      idCardPhotoUrl: stuRow.id_card_photo_url || prev.users.student.idCardPhotoUrl,
                    }
                  : prev.users.student,
              },
            }));
          }
        } catch {
          // ignore live refresh error
        }
      }

      if (supabase && effectiveFaceStatus !== 'APPROVED') {
        const msg =
          effectiveFaceStatus === 'PENDING_APPROVAL'
            ? 'Your Face ID enrollment is waiting for Proctor approval.'
            : 'Enroll your Face ID and get Proctor approval before creating a gate pass.';
        addToast('Face ID Approval Required', msg, 'warning');
        return null;
      }

      const isHosteller =
        student.residenceType === 'Hosteller' || (student.vehicleType || 'None') === 'None';

      // Day Scholars: strictly 9:00 AM – 4:00 PM | Hostellers: 24/7 Anytime, Any Day!
      if (!isHosteller) {
        const windowStatus = getGatePassWindowStatus();
        if (!windowStatus.allowed) {
          addToast(windowStatus.title, windowStatus.message, 'warning');
          return null;
        }
      }

      const randomCode = Math.floor(1000 + Math.random() * 9000);
      const isOneWay = Boolean(notReturningToday);
      const newPass = {
        id: `RIDEX-PASS-${randomCode}`,
        studentId: student.id,
        studentName: student.name,
        usn: student.usn,
        department: student.department,
        phone: student.phone,
        reason,
        destination: destination.trim() || reason,
        date: getTodayISO(),
        requestedAt: new Date().toISOString(),
        expectedReturnTime: isOneWay ? 'Not Returning Today' : expectedReturnTime,
        notReturningToday: isOneWay,
        studentResidenceType: isHosteller ? 'Hosteller' : 'Day Scholar',
        studentGender: student.gender || 'Male',
        wardenApprovalStatus: isHosteller ? 'PENDING_WARDEN' : 'NOT_REQUIRED',
        wardenApprovedBy: null,
        wardenApprovedAt: null,
        status: 'PENDING',
        exitTime: null,
        returnTime: null,
        studentMarkedReturn: false,
        returnVerifiedBySecurity: false,
        approvedBy: null,
        gateCheckpoint: isHosteller ? 'BITM Hostel Gate #2' : gateCheckpoint || 'BITM Main Gate #1',
        notes: notes?.trim() || '',
      };

      setState((prev) => ({
        ...prev,
        gatePasses: [newPass, ...prev.gatePasses],
      }));

      if (supabase) {
        await supabase.from('gate_passes').insert(toDbGatePassRow(newPass));
      }

      if (isHosteller) {
        addToast(
          'Sent to Hostel Warden for Approval',
          `Pass ${newPass.id} submitted. Once your Warden approves it, scan Security's permanent QR at the gate to exit.`,
          'info'
        );
        pushNotification(
          'warden',
          'New Hosteller Outpass Request',
          `${student.name} (${student.usn}) requested exit for ${reason} — ${newPass.id}.`,
          'warning',
          {
            targetGender: student.gender || 'Male',
            targetUsn: student.usn,
          }
        );
      } else {
        addToast(
          'Gate Pass Ready — Scan Security QR',
          isOneWay
            ? `Final Exit pass ${newPass.id} created — scan Security's permanent QR at the gate to record exit.`
            : `Pass ${newPass.id} created — scan Security's permanent QR at the gate to log exit.`,
          'success'
        );
      }

      pushNotification(
        'admin',
        'Gate Pass Submitted',
        `${student.name} (${student.usn}, ${newPass.studentResidenceType}) submitted pass ${newPass.id}.`,
        'info'
      );
      return newPass;
    },
    [state.users.student, addToast, pushNotification, ensureOnline]
  );

  const refreshStudentFaceStatus = useCallback(async () => {
    const student = state.users.student;
    if (!student || !supabase) return null;
    try {
      const { data: row } = await supabase
        .from('students')
        .select('face_status, face_consent_at, id_card_photo_url')
        .eq('id', student.id)
        .maybeSingle();
      if (!row) return null;
      setState((prev) => ({
        ...prev,
        users: {
          ...prev.users,
          student: prev.users.student
            ? {
                ...prev.users.student,
                faceStatus: row.face_status || prev.users.student.faceStatus || 'UNENROLLED',
                faceConsentAt: row.face_consent_at || prev.users.student.faceConsentAt || null,
                idCardPhotoUrl: row.id_card_photo_url || prev.users.student.idCardPhotoUrl || '',
              }
            : prev.users.student,
        },
      }));
      return row;
    } catch {
      return null;
    }
  }, [state.users.student]);

  // Warden approves Hosteller pass -> unlocks Student's Gate QR for Security scan!
  const wardenApprovePass = useCallback(
    async (passId) => {
      if (!ensureOnline()) return;
      const warden = state.users.warden;
      const nowIso = new Date().toISOString();
      const wardenLabel = warden ? `${warden.name} (${warden.hostelAssigned})` : 'Hostel Warden';
      let targetPass = null;

      setState((prev) => {
        const gatePasses = prev.gatePasses.map((p) => {
          if (p.id !== passId) return p;
          targetPass = p;
          return {
            ...p,
            wardenApprovalStatus: 'WARDEN_APPROVED',
            wardenApprovedBy: wardenLabel,
            wardenApprovedAt: nowIso,
            rejectionReason: undefined,
          };
        });
        return { ...prev, gatePasses };
      });

      if (supabase) {
        await supabase
          .from('gate_passes')
          .update({
            warden_approval_status: 'WARDEN_APPROVED',
            warden_approved_by: wardenLabel,
            warden_approved_at: nowIso,
            rejection_reason: null,
          })
          .eq('id', passId);
      }

      if (targetPass) {
        addToast(
          'Hostel Pass Approved — QR Unlocked',
          `${targetPass.studentName} (${targetPass.usn}) can now scan their QR at the gate.`,
          'success'
        );
        pushNotification(
          'student',
          'Warden Approved Your Pass — QR Unlocked!',
          `${wardenLabel} approved pass ${passId}. Show your QR code to Security at the gate.`,
          'success',
          {
            targetUserId: targetPass.studentId,
            targetUsn: targetPass.usn,
            targetGender: targetPass.studentGender,
          }
        );
      }
    },
    [state.users.warden, addToast, pushNotification]
  );

  const wardenRejectPass = useCallback(
    async (passId, reason = 'Declined by Hostel Warden') => {
      if (!ensureOnline()) return;
      const warden = state.users.warden;
      const nowIso = new Date().toISOString();
      const wardenLabel = warden ? `${warden.name} (${warden.hostelAssigned})` : 'Hostel Warden';
      let targetPass = null;

      setState((prev) => {
        const gatePasses = prev.gatePasses.map((p) => {
          if (p.id !== passId) return p;
          targetPass = p;
          return {
            ...p,
            status: 'REJECTED',
            wardenApprovalStatus: 'WARDEN_REJECTED',
            wardenApprovedBy: wardenLabel,
            wardenApprovedAt: nowIso,
            rejectionReason: reason,
          };
        });
        return { ...prev, gatePasses };
      });

      if (supabase) {
        await supabase
          .from('gate_passes')
          .update({
            status: 'REJECTED',
            warden_approval_status: 'WARDEN_REJECTED',
            warden_approved_by: wardenLabel,
            warden_approved_at: nowIso,
            rejection_reason: reason,
          })
          .eq('id', passId);
      }

      if (targetPass) {
        addToast('Hostel Pass Rejected', `Declined pass ${passId} for ${targetPass.studentName}.`, 'error');
        pushNotification(
          'student',
          'Hostel Pass Rejected by Warden',
          `${wardenLabel} declined pass ${passId}: ${reason}`,
          'error',
          {
            targetUserId: targetPass.studentId,
            targetUsn: targetPass.usn,
            targetGender: targetPass.studentGender,
          }
        );
      }
    },
    [state.users.warden, addToast, pushNotification]
  );

  const approveGatePass = useCallback(
    async (passId) => {
      const guard = state.users.security;
      const exitTime = new Date().toISOString();
      const approvedBy = guard ? `${guard.name} (${guard.gateAssigned || 'Main Gate'})` : 'Campus Security';
      let targetPass = null;
      setState((prev) => {
        const gatePasses = prev.gatePasses.map((p) => {
          if (p.id !== passId) return p;
          targetPass = p;
          return {
            ...p,
            status: 'APPROVED',
            exitTime,
            approvedBy,
            rejectionReason: undefined,
          };
        });
        return { ...prev, gatePasses };
      });
      if (supabase) {
        await supabase
          .from('gate_passes')
          .update({
            status: 'APPROVED',
            exit_time: exitTime,
            approved_by: approvedBy,
            rejection_reason: null,
          })
          .eq('id', passId);
      }
      if (targetPass) {
        addToast('Exit Approved', `${targetPass.studentName} (${targetPass.usn}) permitted to exit.`, 'success');
        pushNotification(
          'student',
          'Exit Permitted — Gate Pass Approved',
          `Pass ${passId} approved by ${approvedBy}. Safe travels!`,
          'success',
          {
            targetUserId: targetPass.studentId,
            targetUsn: targetPass.usn,
          }
        );
      }
    },
    [state.users.security, addToast, pushNotification]
  );

  const rejectGatePass = useCallback(
    async (passId, reason = 'Denied by Campus Security') => {
      const guard = state.users.security;
      const approvedBy = guard ? `${guard.name} (${guard.gateAssigned || 'Main Gate'})` : 'Campus Security';
      let targetPass = null;
      setState((prev) => {
        const gatePasses = prev.gatePasses.map((p) => {
          if (p.id !== passId) return p;
          targetPass = p;
          return {
            ...p,
            status: 'REJECTED',
            approvedBy,
            rejectionReason: reason,
          };
        });
        return { ...prev, gatePasses };
      });
      if (supabase) {
        await supabase
          .from('gate_passes')
          .update({
            status: 'REJECTED',
            approved_by: approvedBy,
            rejection_reason: reason,
          })
          .eq('id', passId);
      }
      if (targetPass) {
        addToast('Checkout Rejected', `Pass ${passId} for ${targetPass.studentName} was rejected.`, 'error');
        pushNotification('student', 'Gate Pass Rejected', `Pass ${passId} was declined: ${reason}`, 'error', {
          targetUserId: targetPass.studentId,
          targetUsn: targetPass.usn,
        });
      }
    },
    [state.users.security, addToast, pushNotification]
  );

  const studentMarkReturn = useCallback(
    async (passId) => {
      const existing = state.gatePasses.find((p) => p.id === passId);
      if (existing?.notReturningToday) return;
      const returnTime = new Date().toISOString();
      let targetPass = null;
      setState((prev) => {
        const gatePasses = prev.gatePasses.map((p) => {
          if (p.id !== passId) return p;
          targetPass = p;
          return {
            ...p,
            status: 'RETURNED',
            returnTime,
            studentMarkedReturn: true,
          };
        });
        return { ...prev, gatePasses };
      });
      if (supabase) {
        await supabase
          .from('gate_passes')
          .update({
            status: 'RETURNED',
            return_time: returnTime,
            student_marked_return: true,
          })
          .eq('id', passId);
      }
      if (targetPass) {
        addToast('Return Logged!', 'Welcome back to BITM Campus. Security has been notified.', 'success');
        const stuObj = (state.students || []).find(
          (s) => s.id === targetPass.studentId || s.usn?.toUpperCase() === targetPass.usn?.toUpperCase()
        );
        const returnEmail = stuObj?.parentEmail || getDemoParentEmail(targetPass.usn);
        if (returnEmail) {
          invokeParentExitEmailEdgeFunction({
            supabaseClient: supabase,
            studentName: targetPass.studentName,
            usn: targetPass.usn,
            parentEmail: returnEmail,
            passId: targetPass.id,
            destination: targetPass.destination || targetPass.reason,
            reason: targetPass.reason,
            exitTime: formatTime(targetPass.exitTime),
            expectedReturn: 'Returned Safely',
            alertType: 'RETURN',
            returnTime: formatTime(returnTime),
          }).catch(() => {});
        }
        pushNotification(
          'security',
          'Student Marked Return',
          `${targetPass.studentName} (${targetPass.usn}) logged return on ${passId}. Verify at gate.`,
          'info'
        );
      }
    },
    [state.gatePasses, state.students, addToast, pushNotification]
  );

  const securityVerifyReturn = useCallback(
    async (passId) => {
      const existing = state.gatePasses.find((p) => p.id === passId);
      if (existing?.notReturningToday) return;
      let targetPass = null;
      let finalReturnTime = new Date().toISOString();
      setState((prev) => {
        const gatePasses = prev.gatePasses.map((p) => {
          if (p.id !== passId) return p;
          targetPass = p;
          finalReturnTime = p.returnTime || finalReturnTime;
          return {
            ...p,
            status: 'RETURNED',
            returnTime: finalReturnTime,
            studentMarkedReturn: true,
            returnVerifiedBySecurity: true,
          };
        });
        return { ...prev, gatePasses };
      });
      if (supabase) {
        await supabase
          .from('gate_passes')
          .update({
            status: 'RETURNED',
            return_time: finalReturnTime,
            student_marked_return: true,
            return_verified_by_security: true,
          })
          .eq('id', passId);
      }
      if (targetPass) {
        addToast('Return Verified', `${targetPass.studentName} (${targetPass.usn}) checked back into campus.`, 'success');
        pushNotification(
          'student',
          'Campus Return Verified',
          `Campus Security verified your return for pass ${passId}.`,
          'success',
          {
            targetUserId: targetPass.studentId,
            targetUsn: targetPass.usn,
          }
        );
      }
    },
    [state.gatePasses, state.students, addToast, pushNotification]
  );

  // Shared helper: executes exit approval (with Proctor Alert + Parent SMS) or return verification
  const completePassScan = useCallback(
    async (match, guardObj) => {
      const guard = guardObj || state.users.security;
      const guardLabel = guard
        ? `${guard.name} (${guard.gateAssigned || 'Main Gate'})`
        : 'Campus Security';
      const checkpointName = guard?.gateAssigned || match.gateCheckpoint || 'BITM Main Gate #1';
      const nowIso = new Date().toISOString();

      // BLOCK exit if Hosteller pass does NOT have Warden approval yet!
      if (match.studentResidenceType === 'Hosteller' && match.wardenApprovalStatus === 'PENDING_WARDEN') {
        addToast(
          'Blocked — Warden Approval Pending',
          `${match.studentName} (${match.usn}) is a Hosteller and needs Hostel Warden approval first.`,
          'error'
        );
        return {
          ok: false,
          outcome: 'WARDEN_PENDING',
          pass: match,
          message: 'Blocked: Hosteller pass has NOT been approved by the Hostel Warden yet.',
        };
      }

      if (match.status === 'REJECTED' || match.wardenApprovalStatus === 'WARDEN_REJECTED') {
        addToast('Pass Rejected', `Pass ${match.id} was rejected and cannot be used for exit.`, 'error');
        return {
          ok: false,
          outcome: 'REJECTED',
          pass: match,
          message: `Exit Denied: Pass ${match.id} was rejected.`,
        };
      }

        // CASE 1: PENDING -> Instant Exit Approval & Invoke `send-parent-exit-email` Edge Function (Resend)
      if (match.status === 'PENDING') {
        let studentObj = (state.students || []).find(
          (s) => s.id === match.studentId || s.usn?.toUpperCase() === match.usn?.toUpperCase()
        );

        // Fetch fresh student row from Supabase if parentEmail isn't cached yet
        if ((!studentObj || !studentObj.parentEmail) && supabase) {
          try {
            const { data: stuRows } = await supabase
              .from('students')
              .select('*')
              .or(`id.eq.${match.studentId || ''},usn.eq.${String(match.usn || '').toUpperCase()}`)
              .limit(1);
            if (stuRows && stuRows.length > 0) {
              studentObj = fromDbStudentRow(stuRows[0]);
            }
          } catch (stuErr) {
            console.warn('Student parent contact lookup warn:', stuErr?.message);
          }
        }

        const assignedProctorId =
          studentObj?.proctorId ||
          (state.proctorAssignments || []).find(
            (a) => (a.studentId === match.studentId || a.studentId === studentObj?.id) && a.isActive
          )?.staffId;
        let assignedProctor = assignedProctorId
          ? (state.staff || []).find(
              (st) => st.id === assignedProctorId || st.staffId === assignedProctorId
            )
          : null;

        if (!assignedProctor && assignedProctorId && supabase) {
          try {
            const { data: procRows } = await supabase
              .from('staff')
              .select('*')
              .or(`id.eq.${assignedProctorId},staff_id.eq.${assignedProctorId}`)
              .limit(1);
            if (procRows && procRows.length > 0) {
              assignedProctor = fromDbStaffRow(procRows[0]);
            }
          } catch (procErr) {
            console.warn('Proctor lookup warn:', procErr?.message);
          }
        }

        let proctorNotif = null;
        if (assignedProctor) {
          proctorNotif = {
            id: `pnotif-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
            staffId: assignedProctor.id,
            studentId: match.studentId || studentObj?.id || 'unknown',
            studentName: match.studentName,
            studentUsn: match.usn,
            gatePassId: match.id,
            exitTime: nowIso,
            reason: match.reason,
            destination: match.destination || match.reason,
            expectedReturnTime: match.notReturningToday
              ? 'Not Returning Today'
              : match.expectedReturnTime,
            notReturningToday: Boolean(match.notReturningToday),
            status: 'unread',
            createdAt: nowIso,
          };
        }

        // 1. Update core exit approval in Supabase `gate_passes` first
        if (supabase) {
          try {
            await supabase
              .from('gate_passes')
              .update({
                status: 'APPROVED',
                exit_time: nowIso,
                approved_by: guardLabel,
                gate_checkpoint: checkpointName,
                rejection_reason: null,
              })
              .eq('id', match.id);
          } catch (dbErr) {
            console.warn('Supabase gate pass approval warn:', dbErr);
          }
        }

        // 2. Automatically invoke Supabase Edge Function `send-parent-exit-email` (Resend)
        const parentEmail = (
          studentObj?.parentEmail || getDemoParentEmail(match.usn)
        ).trim().toLowerCase();
        const pName = studentObj?.parentName || 'Parent/Guardian';
        const exitTimeFormatted = formatTime(nowIso);
        const expectedReturnLabel = match.notReturningToday
          ? 'Final Exit'
          : formatTime24To12(match.expectedReturnTime) || match.expectedReturnTime || 'Final Exit';

        const emailResult = await invokeParentExitEmailEdgeFunction({
          supabaseClient: supabase,
          studentName: match.studentName,
          usn: match.usn,
          parentEmail,
          passId: match.id,
          destination: match.destination || match.reason,
          reason: match.reason,
          exitTime: exitTimeFormatted,
          expectedReturn: expectedReturnLabel,
          alertType: 'EXIT',
        });

        const emailAlertStatus = emailResult.emailAlertStatus || 'FAILED';
        const emailSentAt = emailResult.emailSentAt || nowIso;
        const emailSummary = emailResult.summary;

        const parentEmailLog = parentEmail
          ? {
              id: `email-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
              studentId: match.studentId || studentObj?.id || 'unknown',
              studentName: match.studentName,
              studentUsn: match.usn,
              gatePassId: match.id,
              recipientPhone: parentEmail,
              recipientEmail: parentEmail,
              recipientName: pName,
              recipientRelation: studentObj?.parentRelation || 'Parent',
              messageBody: emailSummary,
              status: emailAlertStatus,
              exitTime: nowIso,
              reason: match.reason,
              gateCheckpoint: checkpointName,
              createdAt: nowIso,
            }
          : null;

        const updatedPass = {
          ...match,
          status: 'APPROVED',
          exitTime: nowIso,
          approvedBy: guardLabel,
          gateCheckpoint: checkpointName,
          emailAlertStatus,
          emailSentAt,
          rejectionReason: undefined,
        };

        setState((prev) => ({
          ...prev,
          gatePasses: prev.gatePasses.map((p) => (p.id === match.id ? updatedPass : p)),
          proctorNotifications: proctorNotif
            ? [proctorNotif, ...(prev.proctorNotifications || [])]
            : prev.proctorNotifications,
          parentSmsLogs: parentEmailLog
            ? [parentEmailLog, ...(prev.parentSmsLogs || [])]
            : prev.parentSmsLogs,
        }));

        // 3. Persist email_alert_status, email_sent_at, proctor alert & audit log in Supabase
        if (supabase) {
          try {
            const { error: emailColErr } = await supabase
              .from('gate_passes')
              .update({
                email_alert_status: emailAlertStatus,
                email_sent_at: emailSentAt,
              })
              .eq('id', match.id);
            if (emailColErr) {
              console.warn('Supabase gate_passes email_alert_status update warn:', emailColErr.message);
            }

            if (proctorNotif) {
              const { error: notifErr } = await supabase
                .from('proctor_notifications')
                .insert(toDbProctorNotificationRow(proctorNotif));
              if (notifErr) console.warn('Supabase proctor notification warn:', notifErr.message);
            }

            if (parentEmailLog) {
              const { error: logErr } = await supabase
                .from('parent_sms_logs')
                .insert(toDbParentSmsLogRow(parentEmailLog));
              if (logErr) console.warn('Supabase parent email log warn:', logErr.message);
            }
          } catch (dbErr) {
            console.warn('Supabase exit sync warn:', dbErr);
          }
        }

        if (assignedProctor) {
          pushNotification(
            'proctor',
            'Campus Exit Alert',
            `${match.studentName} (${match.usn}) has exited campus at ${exitTimeFormatted} via ${checkpointName}. Reason: ${match.reason}.`,
            'info',
            {
              targetStaffId: assignedProctor.id,
              targetUsn: match.usn,
            }
          );
        }

        if (emailAlertStatus === 'SENT') {
          addToast(
            'Exit Approved',
            `Exit Approved & Parent Email sent to ${parentEmail}`,
            'success'
          );
        } else if (emailAlertStatus === 'SIMULATED') {
          addToast(
            'Exit Approved (Email Simulated)',
            `Exit Approved & Parent Email sent to ${parentEmail} (Simulation Mode)`,
            'success'
          );
        } else {
          addToast(
            'Exit Approved (Email Failed)',
            `${match.studentName} cleared exit, but parent email failed (${emailResult.error || 'invalid email'}).`,
            'warning'
          );
        }

        pushNotification(
          'student',
          match.notReturningToday ? 'Final Exit Recorded' : 'Gate Exit Approved & Stored',
          `Pass ${match.id} checked out via ${guardLabel}. Safe travels!`,
          'success',
          {
            targetUserId: match.studentId,
            targetUsn: match.usn,
          }
        );

        return {
          ok: true,
          outcome: match.notReturningToday ? 'FINAL_EXIT_APPROVED' : 'EXIT_APPROVED',
          pass: updatedPass,
          guard: { name: guard?.name || 'Campus Security', gateCheckpoint: checkpointName },
          notifiedProctor: assignedProctor
            ? {
                name: assignedProctor.name,
                staffId: assignedProctor.staffId,
                department: assignedProctor.department,
                time: nowIso,
                reason: match.reason,
              }
            : null,
          parentEmailLog,
          emailAlertStatus,
          emailSentAt,
          parentEmail,
          message:
            emailAlertStatus === 'SENT' || emailAlertStatus === 'SIMULATED'
              ? `Exit Approved & Parent Email ${emailAlertStatus === 'SIMULATED' ? 'simulated for' : 'sent to'} ${parentEmail}.`
              : `Exit Approved at ${checkpointName} (Parent Email failed).`,
        };
      }

      // CASE 2: APPROVED + One-Way (Not Returning Today) -> Already completed exit
      if (match.status === 'APPROVED' && match.notReturningToday) {
        addToast(
          'Already Cleared (Final Exit)',
          `${match.studentName} (${match.usn}) already exited — not returning today.`,
          'info'
        );
        return {
          ok: true,
          outcome: 'ALREADY_FINAL_EXIT',
          pass: match,
          message: 'Exit already logged (Not Returning Today — no return scan required).',
        };
      }

      // CASE 3: APPROVED (Returning) or Student-Marked Return -> Instant Return Verification via Gate QR Scan
      if (
        (match.status === 'APPROVED' && !match.notReturningToday) ||
        (match.status === 'RETURNED' && !match.returnVerifiedBySecurity)
      ) {
        const returnTime = nowIso;
        const updatedPass = {
          ...match,
          status: 'RETURNED',
          returnTime,
          studentMarkedReturn: true,
          returnVerifiedBySecurity: true,
        };
        setState((prev) => ({
          ...prev,
          gatePasses: prev.gatePasses.map((p) => (p.id === match.id ? updatedPass : p)),
        }));
        if (supabase) {
          await supabase
            .from('gate_passes')
            .update({
              status: 'RETURNED',
              return_time: returnTime,
              student_marked_return: true,
              return_verified_by_security: true,
            })
            .eq('id', match.id);
        }
        addToast(
          'Gate Return Recorded & Verified',
          `${match.studentName} (${match.usn}) checked back into ${checkpointName}.`,
          'success'
        );

        // Optional return confirmation email to parent
        const stuReturnObj = (state.students || []).find(
          (s) => s.id === match.studentId || s.usn?.toUpperCase() === match.usn?.toUpperCase()
        );
        const returnParentEmail = stuReturnObj?.parentEmail || getDemoParentEmail(match.usn);
        if (returnParentEmail) {
          invokeParentExitEmailEdgeFunction({
            supabaseClient: supabase,
            studentName: match.studentName,
            usn: match.usn,
            parentEmail: returnParentEmail,
            passId: match.id,
            destination: match.destination || match.reason,
            reason: match.reason,
            exitTime: formatTime(match.exitTime),
            expectedReturn: 'Returned Safely',
            alertType: 'RETURN',
            returnTime: formatTime(returnTime),
          }).catch(() => {});
        }
        pushNotification(
          'student',
          'Campus Return Verified',
          `Your return on pass ${match.id} was verified at ${guardLabel}.`,
          'success',
          {
            targetUserId: match.studentId,
            targetUsn: match.usn,
          }
        );
        return {
          ok: true,
          outcome: 'RETURN_VERIFIED',
          pass: updatedPass,
          guard: { name: guard?.name || 'Campus Security', gateCheckpoint: checkpointName },
          message: `Campus Return Verified & Stored at ${checkpointName}.`,
        };
      }

      // CASE 4: Already Returned & Verified
      addToast('Pass Already Completed', `${match.studentName} (${match.usn}) already returned.`, 'info');
      return {
        ok: true,
        outcome: 'ALREADY_RETURNED',
        pass: match,
        message: 'This gate pass is already completed (exit and return logged).',
      };
    },
    [
      state.students,
      state.staff,
      state.proctorAssignments,
      state.users.security,
      addToast,
      pushNotification,
    ]
  );

  // Student scans rotating Security Gate QR token -> server validates HMAC, 40s clock, 150m GPS, replay & triggers email
  // Locate student's active pass + GPS context before running Active Liveness face check
  const prepareGateScanContext = useCallback(
    async (rawQrInput, optionalPassId = null) => {
      if (!ensureOnline()) {
        return {
          ok: false,
          code: 'OFFLINE',
          message: 'No internet connection. Connect to Wi-Fi or mobile data before scanning Gate QR.',
        };
      }
      const student = state.users.student;
      if (!student) {
        return { ok: false, code: 'UNAUTHENTICATED', message: 'Please log in as a student first.' };
      }
      if (!supabase) {
        return {
          ok: false,
          code: 'NO_CLOUD',
          message: 'Server verification unavailable in offline mode.',
        };
      }
      const cleaned = String(rawQrInput || '').trim();
      if (!cleaned) {
        return { ok: false, code: 'EMPTY', message: 'Gate code expired, scan again' };
      }

      const studentPasses = state.gatePasses.filter(
        (p) => p.studentId === student.id || p.usn?.toUpperCase() === student.usn?.toUpperCase()
      );
      let match = optionalPassId
        ? studentPasses.find((p) => p.id === optionalPassId)
        : studentPasses.find(
            (p) =>
              p.status === 'PENDING' ||
              (p.status === 'APPROVED' && !p.notReturningToday)
          );

      if (!match) {
        try {
          const { data } = await supabase
            .from('gate_passes')
            .select('*')
            .eq('usn', student.usn.toUpperCase())
            .order('requested_at', { ascending: false })
            .limit(5);
          if (data && data.length > 0) {
            const mapped = data.map(fromDbGatePassRow);
            match = optionalPassId
              ? mapped.find((p) => p.id === optionalPassId)
              : mapped.find(
                  (p) =>
                    p.status === 'PENDING' ||
                    (p.status === 'APPROVED' && !p.notReturningToday)
                );
            if (match) {
              setState((prev) => ({
                ...prev,
                gatePasses: prev.gatePasses.some((p) => p.id === match.id)
                  ? prev.gatePasses.map((p) => (p.id === match.id ? match : p))
                  : [match, ...prev.gatePasses],
              }));
            }
          }
        } catch {
          // ignore
        }
      }

      if (!match) {
        return {
          ok: false,
          code: 'NO_APPROVED_PASS',
          message: 'No approved pass',
        };
      }

      let gps;
      try {
        gps = await getCurrentGpsPosition();
      } catch (gpsErr) {
        return {
          ok: false,
          code: 'GPS_REQUIRED',
          message: gpsErr?.message || 'Not at the gate',
        };
      }

      return { ok: true, qrToken: cleaned, pass: match, gps };
    },
    [ensureOnline, state.users.student, state.gatePasses]
  );

  // Server-side Active Liveness + ArcFace embedding check -> Security Phase-1 queue
  const verifyGateQrFaceScan = useCallback(
    async ({
      token,
      passId,
      gps,
      challenges = [],
      framesBase64 = [],
      manualOverrideRequest = false,
      manualReason = '',
    }) => {
      if (!ensureOnline()) {
        return { ok: false, error: 'No internet connection.' };
      }
      if (!supabase) {
        return { ok: false, error: 'Server verification unavailable offline.' };
      }

      const deviceMeta = await getDeviceBindingMetadata();
      const { data: result, error: invokeErr } = await supabase.functions.invoke(
        'verify-face-scan',
        {
          body: {
            token,
            passId,
            lat: gps?.lat,
            lng: gps?.lng,
            deviceId: deviceMeta.deviceId,
            deviceModel: deviceMeta.deviceModel,
            platform: deviceMeta.platform,
            integrityToken: deviceMeta.integrityToken,
            challenges,
            framesBase64,
            manualOverrideRequest,
            manualReason,
          },
        }
      );

      let payload = result;
      if (!payload && invokeErr) {
        try {
          if (invokeErr.context && typeof invokeErr.context.json === 'function') {
            payload = await invokeErr.context.json();
          }
        } catch {
          // ignore
        }
      }

      if (!payload) {
        return {
          ok: false,
          code: 'SERVER_ERROR',
          error: invokeErr?.message || 'Verification service could not be reached.',
          allowManualOverride: true,
        };
      }

      if (payload.ok && payload.pass) {
        const updatedPass = fromDbGatePassRow(payload.pass);
        setState((prev) => ({
          ...prev,
          gatePasses: prev.gatePasses.some((p) => p.id === updatedPass.id)
            ? prev.gatePasses.map((p) => (p.id === updatedPass.id ? updatedPass : p))
            : [updatedPass, ...prev.gatePasses],
        }));
      }

      if (payload.ok && payload.mode === 'PENDING_SECURITY') {
        addToast(
          payload.badge || 'Queued for Security',
          payload.message || 'Show screen to Gate Security for final sign-off.',
          payload.matchVerdict === 'STRONG' ? 'success' : 'info'
        );
      }

      return payload;
    },
    [ensureOnline, addToast]
  );

  const processStudentGateQrScan = useCallback(
    async (rawQrInput, optionalPassId = null) => {
      if (!ensureOnline()) {
        return {
          ok: false,
          outcome: 'OFFLINE',
          message: 'No internet connection. Connect to Wi-Fi or mobile data before scanning Gate QR.',
        };
      }
      const student = state.users.student;
      if (!student) {
        return { ok: false, outcome: 'UNAUTHENTICATED', message: 'Please log in as a student first.' };
      }
      if (!supabase) {
        return {
          ok: false,
          outcome: 'NO_CLOUD',
          message: 'Server verification unavailable in offline mode.',
        };
      }

      const cleaned = String(rawQrInput || '').trim();
      if (!cleaned) {
        return { ok: false, outcome: 'EMPTY', message: 'Gate code expired, scan again' };
      }

      // Locate student's targeted or active Gate Pass
      const studentPasses = state.gatePasses.filter(
        (p) => p.studentId === student.id || p.usn?.toUpperCase() === student.usn?.toUpperCase()
      );
      let match = optionalPassId
        ? studentPasses.find((p) => p.id === optionalPassId)
        : studentPasses.find(
            (p) =>
              p.status === 'PENDING' ||
              (p.status === 'APPROVED' && !p.notReturningToday)
          );

      // Live Supabase lookup in case pass was just approved on another device
      if (!match) {
        const { data } = await supabase
          .from('gate_passes')
          .select('*')
          .eq('usn', student.usn.toUpperCase())
          .order('requested_at', { ascending: false })
          .limit(5);
        if (data && data.length > 0) {
          const mapped = data.map(fromDbGatePassRow);
          match = optionalPassId
            ? mapped.find((p) => p.id === optionalPassId)
            : mapped.find(
                (p) =>
                  p.status === 'PENDING' ||
                  (p.status === 'APPROVED' && !p.notReturningToday)
              );
          if (match) {
            setState((prev) => ({
              ...prev,
              gatePasses: prev.gatePasses.some((p) => p.id === match.id)
                ? prev.gatePasses.map((p) => (p.id === match.id ? match : p))
                : [match, ...prev.gatePasses],
            }));
          }
        }
      }

      if (!match) {
        return {
          ok: false,
          outcome: 'NO_APPROVED_PASS',
          message: 'No approved pass',
        };
      }

      // Acquire student GPS coordinates for server-side 150m gate geofence check
      let pos;
      try {
        pos = await getCurrentGpsPosition();
      } catch (gpsErr) {
        return {
          ok: false,
          outcome: 'GPS_REQUIRED',
          message: gpsErr?.message || 'Not at the gate',
        };
      }

      const { data: result, error: invokeErr } = await supabase.functions.invoke('gate-scan', {
        body: {
          token: cleaned,
          passId: match.id,
          studentId: student.id,
          studentUsn: student.usn,
          lat: pos.lat,
          lng: pos.lng,
        },
      });

      if (invokeErr || !result) {
        const fallbackMsg = invokeErr?.message || 'Gate code expired, scan again';
        addToast('Gate Scan Failed', fallbackMsg, 'error');
        return { ok: false, outcome: 'SERVER_ERROR', message: fallbackMsg };
      }

      if (!result.ok) {
        const errMsg = result.message || result.error || 'Gate code expired, scan again';
        addToast('Gate Scan Rejected', errMsg, 'error');
        return {
          ok: false,
          outcome: result.code || 'REJECTED',
          distanceMeters: result.distanceMeters,
          message: errMsg,
        };
      }

      const updatedPass = result.pass ? fromDbGatePassRow(result.pass) : match;
      const emailLog = result.parentEmail
        ? {
            id: `email-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            gatePassId: updatedPass.id,
            studentId: updatedPass.studentId,
            studentName: updatedPass.studentName,
            usn: updatedPass.usn,
            recipientEmail: result.parentEmail,
            status: result.emailAlertStatus || 'FAILED',
            sentAt: result.emailSentAt || result.timestamp || new Date().toISOString(),
          }
        : null;

      setState((prev) => ({
        ...prev,
        gatePasses: prev.gatePasses.some((p) => p.id === updatedPass.id)
          ? prev.gatePasses.map((p) => (p.id === updatedPass.id ? updatedPass : p))
          : [updatedPass, ...prev.gatePasses],
        parentSmsLogs: emailLog ? [emailLog, ...(prev.parentSmsLogs || [])] : prev.parentSmsLogs,
      }));

      addToast(
        result.outcome === 'RETURN_VERIFIED' ? 'Campus Return Verified' : 'Gate Exit Logged',
        result.emailAlertStatus === 'FAILED'
          ? `${result.message} Parent email failed: ${result.emailError || 'sender not configured'}`
          : result.message,
        result.emailAlertStatus === 'FAILED' ? 'warning' : 'success'
      );

      return {
        ok: true,
        outcome: result.outcome,
        pass: updatedPass,
        timestamp: result.timestamp,
        parentEmail: result.parentEmail,
        emailAlertStatus: result.emailAlertStatus,
        emailError: result.emailError || null,
        parentEmailLog: emailLog,
        message: result.message,
      };
    },
    [state.users.student, state.gatePasses, ensureOnline, addToast]
  );

  // Guard manual lookup/override (still supported for offline/low-battery cases)
  const processSecurityQrScan = useCallback(
    async (rawInput) => {
      if (!ensureOnline()) {
        return {
          ok: false,
          outcome: 'OFFLINE',
          message: 'No internet connection. Connect to Wi-Fi or mobile data to verify Gate Passes.',
        };
      }
      const cleaned = String(rawInput || '').trim();
      if (!cleaned) return { ok: false, outcome: 'EMPTY', message: 'Empty Pass ID / USN.' };

      let searchKey = cleaned;
      try {
        const parsed = JSON.parse(cleaned);
        if (parsed.passId) searchKey = parsed.passId;
      } catch {
        // Plain Pass ID or USN
      }

      const q = searchKey.toLowerCase();
      let match = state.gatePasses.find(
        (p) => p.id.toLowerCase() === q || (p.usn.toLowerCase() === q && p.status !== 'RETURNED')
      );

      if (!match && supabase) {
        const upper = searchKey.toUpperCase();
        const { data } = await supabase
          .from('gate_passes')
          .select('*')
          .or(`id.eq.${upper},usn.eq.${upper}`)
          .order('requested_at', { ascending: false })
          .limit(1);
        if (data && data.length > 0) {
          match = fromDbGatePassRow(data[0]);
          setState((prev) => ({
            ...prev,
            gatePasses: prev.gatePasses.some((p) => p.id === match.id)
              ? prev.gatePasses
              : [match, ...prev.gatePasses],
          }));
        }
      }

      if (!match) {
        addToast('Pass Not Found', `No gate pass matches "${searchKey}".`, 'error');
        return { ok: false, outcome: 'NOT_FOUND', message: `No gate pass matches "${searchKey}".` };
      }

      return completePassScan(match, state.users.security);
    },
    [state.gatePasses, state.users.security, addToast, completePassScan]
  );

  // --- N STUDENTS TO M PROCTORS ASSIGNMENT ENGINE ---
  const assignStudentsToProctor = useCallback(
    async (staffId, studentIds, assignedBy = 'Admin') => {
      const targetProctor = (state.staff || []).find(
        (s) => s.id === staffId || s.staffId === staffId
      );
      if (!targetProctor) {
        addToast('Proctor Not Found', 'Selected staff member does not exist.', 'error');
        return false;
      }

      const nowIso = new Date().toISOString();
      const uniqueStudentIds = Array.from(new Set(studentIds));

      setState((prev) => {
        const updatedStudents = prev.students.map((stu) => {
          if (uniqueStudentIds.includes(stu.id)) {
            return {
              ...stu,
              proctorId: targetProctor.id,
              proctorName: targetProctor.name,
            };
          }
          return stu;
        });

        const newAssignments = uniqueStudentIds.map((sId) => ({
          id: `asgn-${targetProctor.id}-${sId}`,
          studentId: sId,
          staffId: targetProctor.id,
          assignedBy,
          assignedAt: nowIso,
          isActive: true,
          notes: `Assigned to ${targetProctor.name}`,
        }));

        const filteredOld = (prev.proctorAssignments || []).filter(
          (a) => !uniqueStudentIds.includes(a.studentId)
        );

        return {
          ...prev,
          students: updatedStudents,
          proctorAssignments: [...newAssignments, ...filteredOld],
        };
      });

      if (supabase) {
        try {
          await supabase
            .from('students')
            .update({
              proctor_id: targetProctor.id,
              proctor_name: targetProctor.name,
            })
            .in('id', uniqueStudentIds);

          for (const sId of uniqueStudentIds) {
            await supabase
              .from('student_proctor_assignments')
              .upsert(
                {
                  id: `asgn-${targetProctor.id}-${sId}`,
                  student_id: sId,
                  staff_id: targetProctor.id,
                  assigned_by: assignedBy,
                  assigned_at: nowIso,
                  is_active: true,
                  notes: `Assigned to ${targetProctor.name}`,
                },
                { onConflict: 'id' }
              );
          }
        } catch (err) {
          console.warn('Failed to persist proctor assignments in Supabase:', err);
        }
      }

      addToast(
        'Proctoring Assigned',
        `Assigned ${uniqueStudentIds.length} student(s) to ${targetProctor.name} (${targetProctor.department}).`,
        'success'
      );
      return true;
    },
    [state.staff, addToast]
  );

  const unassignStudentFromProctor = useCallback(
    async (studentId) => {
      setState((prev) => ({
        ...prev,
        students: prev.students.map((s) =>
          s.id === studentId ? { ...s, proctorId: null, proctorName: '' } : s
        ),
        proctorAssignments: (prev.proctorAssignments || []).filter((a) => a.studentId !== studentId),
      }));

      if (supabase) {
        await supabase
          .from('students')
          .update({ proctor_id: null, proctor_name: '' })
          .eq('id', studentId);
        await supabase
          .from('student_proctor_assignments')
          .delete()
          .eq('student_id', studentId);
      }
      addToast('Student Unassigned', 'Removed student from proctor roster.', 'info');
    },
    [addToast]
  );

  const markProctorNotificationRead = useCallback(
    async (notifId) => {
      setState((prev) => ({
        ...prev,
        proctorNotifications: (prev.proctorNotifications || []).map((n) =>
          n.id === notifId ? { ...n, status: 'read' } : n
        ),
      }));
      if (supabase) {
        await supabase
          .from('proctor_notifications')
          .update({ status: 'read' })
          .eq('id', notifId);
      }
    },
    []
  );

  const markAllProctorNotificationsRead = useCallback(
    async (staffId) => {
      setState((prev) => ({
        ...prev,
        proctorNotifications: (prev.proctorNotifications || []).map((n) =>
          !staffId || n.staffId === staffId ? { ...n, status: 'read' } : n
        ),
      }));
      if (supabase) {
        let q = supabase.from('proctor_notifications').update({ status: 'read' });
        if (staffId) q = q.eq('staff_id', staffId);
        await q;
      }
      addToast('Alerts Cleared', 'Marked all exit alerts as read.', 'success');
    },
    [addToast]
  );

  const addStaffMember = useCallback(
    async (staffData) => {
      const staffId = String(staffData.staffId || '').trim().toUpperCase();
      const newStaff = {
        id: `stf-${staffId.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
        role: 'proctor',
        usn: staffId,
        staffId,
        name: staffData.name.trim(),
        email: staffData.email.trim(),
        password: staffData.password?.trim() || 'proctor@123',
        department: staffData.department || 'CSE (Computer Science)',
        designation: staffData.designation || 'Assistant Professor & Proctor',
        phone: staffData.phone?.trim() || '',
        cabin: staffData.cabin?.trim() || '',
        isProctor: true,
        createdAt: new Date().toISOString(),
        avatarColor: 'from-blue-600 to-cyan-600',
      };

      setState((prev) => {
        const exists = (prev.staff || []).some((s) => s.staffId === staffId);
        const staff = exists
          ? prev.staff.map((s) => (s.staffId === staffId ? newStaff : s))
          : [...(prev.staff || []), newStaff];
        return { ...prev, staff };
      });

      if (supabase) {
        await supabase.from('staff').upsert(toDbStaffRow(newStaff), { onConflict: 'staff_id' });
      }

      addToast(
        'Staff Proctor Added',
        `${newStaff.name} registered as Faculty Proctor (${newStaff.department}).`,
        'success'
      );
      return newStaff;
    },
    [addToast]
  );

  const isNotificationForActiveUser = useCallback(
    (notif, activeRoleValue, userObj, passesList = []) => {
      if (!notif || notif.targetRole !== activeRoleValue) return false;

      if (activeRoleValue === 'student') {
        const userId = userObj?.id;
        const userUsn = String(userObj?.usn || '').toUpperCase();
        const userName = String(userObj?.name || '').toLowerCase();
        const userGender = userObj?.gender;
        const isDayScholar =
          userObj?.residenceType === 'Day Scholar' ||
          (userObj?.residenceType !== 'Hosteller' && (userObj?.vehicleType || 'None') !== 'None');

        // Explicit user/USN targeting
        if (notif.targetUserId || notif.targetUsn) {
          const matchesId = Boolean(notif.targetUserId && userId && notif.targetUserId === userId);
          const matchesUsn = Boolean(
            notif.targetUsn && userUsn && String(notif.targetUsn).toUpperCase() === userUsn
          );
          return matchesId || matchesUsn;
        }
        if (notif.targetGender && userGender && notif.targetGender !== userGender) {
          return false;
        }

        // Legacy fallback for previously saved untagged notifications in localStorage
        const msg = String(notif.message || '');
        const passMatch = msg.match(/(RIDEX|ALBIX)-PASS-\d+/i);
        if (passMatch) {
          const passId = passMatch[0].toUpperCase();
          const ownerPass = passesList.find((p) => p.id?.toUpperCase() === passId);
          if (!ownerPass) return false;
          return (
            ownerPass.studentId === userId ||
            String(ownerPass.usn || '').toUpperCase() === userUsn
          );
        }

        // Block warden/hostel alerts from showing up for Day Scholars or opposite gender
        if (isDayScholar && /warden|hostel/i.test(`${notif.title || ''} ${msg}`)) {
          return false;
        }
        if (userGender === 'Male' && /girls hostel/i.test(msg)) return false;
        if (userGender === 'Female' && /boys hostel/i.test(msg)) return false;

        // Require explicit mention of current student's USN or name if no target metadata
        const msgLower = msg.toLowerCase();
        return Boolean(
          (userUsn && msg.toUpperCase().includes(userUsn)) ||
            (userName && msgLower.includes(userName))
        );
      }

      if (activeRoleValue === 'warden') {
        if (notif.targetGender && userObj?.genderScope) {
          return notif.targetGender === userObj.genderScope;
        }
        return true;
      }

      if (activeRoleValue === 'proctor') {
        if (notif.targetStaffId && userObj?.id) {
          return notif.targetStaffId === userObj.id;
        }
        return true;
      }

      return true;
    },
    []
  );

  const markNotificationRead = useCallback((id) => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
    }));
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setState((prev) => {
      const userObj = prev.users[prev.activeRole];
      return {
        ...prev,
        notifications: prev.notifications.map((n) =>
          isNotificationForActiveUser(n, prev.activeRole, userObj, prev.gatePasses)
            ? { ...n, read: true }
            : n
        ),
      };
    });
  }, [isNotificationForActiveUser]);

  const proctorExitAlerts = (state.proctorNotifications || []).filter(
    (n) => n.staffId === state.users.proctor?.id
  );
  const unreadProctorAlerts = proctorExitAlerts.filter((n) => n.status === 'unread').length;

  const roleNotifications = state.notifications.filter((n) =>
    isNotificationForActiveUser(n, state.activeRole, currentUser, state.gatePasses)
  );
  const unreadCount =
    state.activeRole === 'proctor'
      ? unreadProctorAlerts + roleNotifications.filter((n) => !n.read).length
      : roleNotifications.filter((n) => !n.read).length;

  return (
    <AppContext.Provider
      value={{
        ...state,
        currentUser,
        supabaseStatus,
        isSupabaseConfigured,
        isOnline,
        retryConnection,
        dbCounts,
        syncStudentsFromSupabase,
        searchStudentsInSupabase,
        darkMode,
        setDarkMode,
        toggleDarkMode: () => setDarkMode((d) => !d),
        activeTab,
        setActiveTab,
        toasts,
        addToast,
        dismissToast,
        roleNotifications,
        unreadCount,
        markNotificationRead,
        markAllNotificationsRead,
        loginWithCredentials,
        registerStudent,
        logout,
        updateProfile,
        updateGuardianContact,
        changePassword,
        addStudentRow,
        updateStudentRow,
        deleteStudentRows,
        importStudentsBulk,
        loginAsStudentRow,
        createRideRequest,
        acceptRideRequest,
        releaseOrCancelRideRequest,
        completeRideRequest,
        createGatePass,
        wardenApprovePass,
        wardenRejectPass,
        approveGatePass,
        rejectGatePass,
        studentMarkReturn,
        securityVerifyReturn,
        processSecurityQrScan,
        processStudentGateQrScan,
        prepareGateScanContext,
        verifyGateQrFaceScan,
        refreshStudentFaceStatus,
        securityPersonnel: state.securityPersonnel || [],
        staff: state.staff || [],
        proctorAssignments: state.proctorAssignments || [],
        proctorNotifications: state.proctorNotifications || [],
        parentSmsLogs: state.parentSmsLogs || [],
        parentEmailLogs: state.parentSmsLogs || [],
        assignStudentsToProctor,
        unassignStudentFromProctor,
        markProctorNotificationRead,
        markAllProctorNotificationsRead,
        addStaffMember,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
