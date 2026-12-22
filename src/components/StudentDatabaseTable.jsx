import React, { useState, useMemo, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Database,
  Plus,
  Upload,
  Download,
  Trash2,
  Search,
  Edit3,
  Check,
  X,
  LogIn,
  FileSpreadsheet,
  Copy,
  RefreshCw,
  Cloud,
  HardDrive,
  CheckCircle2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { DEPARTMENTS } from '../data/seedData';
import { exportToCSV, getTodayISO } from '../utils/formatters';
import { parseCSVText } from '../utils/csvParser';

const SUPABASE_SQL_SNIPPET = `create table if not exists public.students (
  id text primary key,
  usn text unique not null,
  name text not null,
  gender text not null check (gender in ('Male', 'Female')),
  department text not null,
  semester text default '3rd Sem',
  email text unique not null,
  phone text default '',
  vehicle_type text default 'None',
  vehicle_model text default '',
  location_opt_in boolean default true,
  created_at timestamptz default now()
);

alter table public.students enable row level security;
create policy "Allow public access (demo)" on public.students
  for all using (true) with check (true);`;

export default function StudentDatabaseTable() {
  const {
    students,
    staff = [],
    wardens = [],
    securityPersonnel = [],
    admins = [],
    supabaseStatus,
    isSupabaseConfigured,
    dbCounts,
    syncStudentsFromSupabase,
    searchStudentsInSupabase,
    addStudentRow,
    updateStudentRow,
    deleteStudentRows,
    importStudentsBulk,
    loginAsStudentRow,
    addToast,
  } = useApp();

  const [activeTable, setActiveTable] = useState('students'); // 'students' | 'staff' | 'wardens' | 'security_personnel' | 'admins'
  const [search, setSearch] = useState('');
  const [genderFilter, setGenderFilter] = useState('ALL');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [selectedIds, setSelectedIds] = useState([]);

  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState({});

  const [insertOpen, setInsertOpen] = useState(false);
  const [newRow, setNewRow] = useState({
    usn: '',
    name: '',
    gender: 'Male',
    department: DEPARTMENTS[0],
    semester: '3rd Sem',
    email: '',
    password: '',
    phone: '',
    vehicleType: 'None',
    vehicleModel: '',
  });

  const [sqlModalOpen, setSqlModalOpen] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [remoteRows, setRemoteRows] = useState(null);
  const fileInputRef = useRef(null);

  // Server-side indexed search when DB scales beyond initial 500-row slice
  useEffect(() => {
    if (!isSupabaseConfigured || !searchStudentsInSupabase) {
      setRemoteRows(null);
      return;
    }
    const hasFilter = Boolean(search.trim()) || genderFilter !== 'ALL' || deptFilter !== 'ALL';
    const isLargeDb = typeof dbCounts?.students === 'number' && dbCounts.students > students.length;
    if (!hasFilter || !isLargeDb) {
      setRemoteRows(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      const results = await searchStudentsInSupabase({
        search,
        gender: genderFilter,
        department: deptFilter,
        limit: 200,
      });
      if (!cancelled && Array.isArray(results)) {
        setRemoteRows(results);
      }
    }, 280);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [search, genderFilter, deptFilter, isSupabaseConfigured, dbCounts?.students, students.length, searchStudentsInSupabase]);

  const filteredStudents = useMemo(() => {
    if (Array.isArray(remoteRows)) return remoteRows;
    return students.filter((s) => {
      if (genderFilter !== 'ALL' && s.gender !== genderFilter) return false;
      if (deptFilter !== 'ALL' && s.department !== deptFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const hay = `${s.usn} ${s.name} ${s.email} ${s.phone} ${s.department} ${s.vehicleModel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [students, remoteRows, genderFilter, deptFilter, search]);

  const allVisibleSelected =
    filteredStudents.length > 0 && filteredStudents.every((s) => selectedIds.includes(s.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredStudents.map((s) => s.id));
    }
  };

  const toggleRowSelect = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const startEditing = (student) => {
    setEditingId(student.id);
    setEditDraft({
      usn: student.usn,
      name: student.name,
      gender: student.gender,
      department: student.department,
      semester: student.semester || '3rd Sem',
      email: student.email,
      password: student.password || 'bitm@123',
      phone: student.phone,
      vehicleType: student.vehicleType || 'None',
      vehicleModel: student.vehicleModel || '',
    });
  };

  const handleSaveEdit = async (id) => {
    await updateStudentRow(id, editDraft);
    setEditingId(null);
  };

  const handleInsertSubmit = async (e) => {
    e.preventDefault();
    if (!newRow.usn.trim() || !newRow.name.trim()) return;
    await addStudentRow(newRow);
    setInsertOpen(false);
    setNewRow({
      usn: '',
      name: '',
      gender: 'Male',
      department: DEPARTMENTS[0],
      semester: '3rd Sem',
      email: '',
      password: '',
      phone: '',
      vehicleType: 'None',
      vehicleModel: '',
    });
  };

  const handleDeleteSelected = async () => {
    await deleteStudentRows(selectedIds);
    setSelectedIds([]);
  };

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const text = String(ev.target?.result || '');
      const parsed = parseCSVText(text);
      await importStudentsBulk(parsed, 'merge');
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleDownloadTemplate = () => {
    const headers = [
      'usn',
      'name',
      'gender',
      'department',
      'semester',
      'email',
      'password',
      'phone',
      'vehicle_type',
      'vehicle_model',
    ];
    exportToCSV('ridex-students-template.csv', headers, []);
    addToast('Template Downloaded', 'Fill student rows in Excel/Sheets and click Import CSV.', 'info');
  };

  const handleExportTableCSV = () => {
    const headers = [
      'usn',
      'name',
      'gender',
      'department',
      'semester',
      'email',
      'phone',
      'vehicle_type',
      'vehicle_model',
    ];
    const rows = filteredStudents.map((s) => [
      s.usn,
      s.name,
      s.gender,
      s.department,
      s.semester || '3rd Sem',
      s.email,
      s.phone,
      s.vehicleType || 'None',
      s.vehicleModel || '',
    ]);
    exportToCSV(`ridex-public-students-${getTodayISO()}.csv`, headers, rows);
    addToast('Table Exported', `Exported ${rows.length} rows from public.students.`, 'success');
  };

  const handleCopySql = () => {
    navigator.clipboard?.writeText(SUPABASE_SQL_SNIPPET);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 2000);
  };

  return (
    <div className="space-y-4">
      {/* Supabase Table Selector Pills */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { id: 'students', label: 'public.students', count: dbCounts?.students ?? students.length },
          { id: 'staff', label: 'public.staff (proctors)', count: staff.length },
          { id: 'wardens', label: 'public.wardens', count: wardens.length },
          { id: 'security_personnel', label: 'public.security_personnel', count: securityPersonnel.length },
          { id: 'admins', label: 'public.admins', count: admins.length },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTable(t.id)}
            className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 font-mono text-xs font-medium transition active:scale-[0.98] ${
              activeTable === t.id
                ? 'border-accent/50 bg-accent-tint text-ink-primary'
                : 'border-subtle bg-surface text-ink-secondary hover-border hover:text-ink-primary'
            }`}
          >
            <Database className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>{t.label}</span>
            <span className="rounded bg-canvas px-1.5 py-0.5 text-[10px] text-ink-secondary tabular-nums">
              {t.count}
            </span>
          </button>
        ))}
      </div>

      {/* Staff / Proctors Table View */}
      {activeTable === 'staff' && (
        <div className="overflow-hidden rounded-lg border border-subtle bg-surface">
          <div className="border-b border-subtle bg-canvas px-4 py-3">
            <span className="font-mono text-xs font-semibold text-ink-primary">
              public.staff
            </span>
            <p className="text-[11px] text-ink-secondary">
              BITM Faculty Proctors &amp; Advisors — notified automatically when proctorees checkout at gate
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-subtle bg-canvas font-mono text-[11px] font-medium text-ink-secondary">
                  <th className="px-4 py-2.5">staff_id</th>
                  <th className="px-4 py-2.5">name</th>
                  <th className="px-4 py-2.5">email</th>
                  <th className="px-4 py-2.5">password</th>
                  <th className="px-4 py-2.5">department</th>
                  <th className="px-4 py-2.5">designation</th>
                  <th className="px-4 py-2.5">phone</th>
                  <th className="px-4 py-2.5">cabin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-divider">
                {staff.map((st) => (
                  <tr key={st.id} className="hover:bg-raised">
                    <td className="px-4 py-2.5 font-mono font-medium text-accent tabular-nums">
                      {st.staffId}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-ink-primary">
                      {st.name}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-ink-secondary">
                      {st.email}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-ink-secondary">
                      {st.password}
                    </td>
                    <td className="px-4 py-2.5 text-ink-secondary">{st.department}</td>
                    <td className="px-4 py-2.5 text-ink-secondary">{st.designation}</td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-ink-secondary">{st.phone}</td>
                    <td className="px-4 py-2.5 text-ink-secondary">{st.cabin || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Wardens Table View */}
      {activeTable === 'wardens' && (
        <div className="overflow-hidden rounded-lg border border-subtle bg-surface">
          <div className="border-b border-subtle bg-canvas px-4 py-3">
            <span className="font-mono text-xs font-semibold text-ink-primary">
              public.wardens
            </span>
            <p className="text-[11px] text-ink-secondary">
              BITM Hostel Wardens — approves 24/7 Hosteller outpasses before Gate QR unlocks
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-subtle bg-canvas font-mono text-[11px] font-medium text-ink-secondary">
                  <th className="px-4 py-2.5">warden_id</th>
                  <th className="px-4 py-2.5">name</th>
                  <th className="px-4 py-2.5">email</th>
                  <th className="px-4 py-2.5">password</th>
                  <th className="px-4 py-2.5">hostel_assigned</th>
                  <th className="px-4 py-2.5">gender_scope</th>
                  <th className="px-4 py-2.5">phone</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-divider">
                {wardens.map((w) => (
                  <tr key={w.id} className="hover:bg-raised">
                    <td className="px-4 py-2.5 font-mono font-medium text-accent tabular-nums">{w.wardenId}</td>
                    <td className="px-4 py-2.5 font-medium text-ink-primary">{w.name}</td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-ink-secondary">{w.email}</td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-ink-secondary">{w.password}</td>
                    <td className="px-4 py-2.5 text-ink-secondary">{w.hostelAssigned}</td>
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center gap-1.5 rounded-md border border-subtle bg-canvas px-2 py-0.5 text-[10px] font-medium text-ink-secondary">
                        <span className={`h-1.5 w-1.5 rounded-full ${w.genderScope === 'Female' ? 'bg-status-warning' : 'bg-accent'}`} />
                        {w.genderScope === 'Female' ? 'Girls Hostel' : 'Boys Hostel'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-ink-secondary">{w.phone}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Security Personnel Table View */}
      {activeTable === 'security_personnel' && (
        <div className="overflow-hidden rounded-lg border border-subtle bg-surface">
          <div className="border-b border-subtle bg-canvas px-4 py-3">
            <span className="font-mono text-xs font-semibold text-ink-primary">
              public.security_personnel
            </span>
            <p className="text-[11px] text-ink-secondary">
              3 BITM Security Guard login credentials synced with Supabase
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-subtle bg-canvas font-mono text-[11px] font-medium text-ink-secondary">
                  <th className="px-4 py-2.5">badge_id</th>
                  <th className="px-4 py-2.5">name</th>
                  <th className="px-4 py-2.5">email</th>
                  <th className="px-4 py-2.5">password</th>
                  <th className="px-4 py-2.5">gate_assigned</th>
                  <th className="px-4 py-2.5">shift</th>
                  <th className="px-4 py-2.5">phone</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-divider">
                {securityPersonnel.map((g) => (
                  <tr key={g.id} className="hover:bg-raised">
                    <td className="px-4 py-2.5 font-mono font-medium text-status-success-fg tabular-nums">{g.badgeId}</td>
                    <td className="px-4 py-2.5 font-medium text-ink-primary">{g.name}</td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-ink-secondary">{g.email}</td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-ink-secondary">{g.password}</td>
                    <td className="px-4 py-2.5 text-ink-secondary">{g.gateAssigned}</td>
                    <td className="px-4 py-2.5 text-ink-secondary">{g.shift}</td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-ink-secondary">{g.phone}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Admins Table View */}
      {activeTable === 'admins' && (
        <div className="overflow-hidden rounded-lg border border-subtle bg-surface">
          <div className="border-b border-subtle bg-canvas px-4 py-3">
            <span className="font-mono text-xs font-semibold text-ink-primary">
              public.admins
            </span>
            <p className="text-[11px] text-ink-secondary">
              BITM Campus Administration login credentials synced with Supabase
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-subtle bg-canvas font-mono text-[11px] font-medium text-ink-secondary">
                  <th className="px-4 py-2.5">admin_id</th>
                  <th className="px-4 py-2.5">name</th>
                  <th className="px-4 py-2.5">email</th>
                  <th className="px-4 py-2.5">password</th>
                  <th className="px-4 py-2.5">designation</th>
                  <th className="px-4 py-2.5">phone</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-divider">
                {admins.map((a) => (
                  <tr key={a.id} className="hover:bg-raised">
                    <td className="px-4 py-2.5 font-mono font-medium text-accent tabular-nums">{a.adminId}</td>
                    <td className="px-4 py-2.5 font-medium text-ink-primary">{a.name}</td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-ink-secondary">{a.email}</td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-ink-secondary">{a.password}</td>
                    <td className="px-4 py-2.5 text-ink-secondary">{a.designation}</td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-ink-secondary">{a.phone}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Supabase-Style Students Table Toolbar */}
      {activeTable === 'students' && (
      <div className="overflow-hidden rounded-lg border border-subtle bg-surface">
        {/* Top Schema Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle bg-canvas px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-md border border-subtle bg-raised text-status-success-fg">
                <Database className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-ink-primary">
                    public.students
                  </span>
                  <span className="rounded border border-subtle bg-canvas px-1.5 py-0.5 font-mono text-[10px] font-medium text-ink-secondary tabular-nums">
                    {dbCounts?.students ?? students.length} rows
                  </span>
                </div>
                <p className="text-[11px] text-ink-secondary">
                  Relational grid · Double-click any row to edit cells inline
                </p>
              </div>
            </div>

            {/* Connection Badge */}
            <button
              type="button"
              onClick={() => setSqlModalOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                supabaseStatus === 'connected'
                  ? 'border-emerald-500/25 bg-status-success/10 text-status-success-fg'
                  : 'border-subtle bg-canvas text-ink-secondary hover-border'
              }`}
            >
              {supabaseStatus === 'connected' ? (
                <>
                  <Cloud className="h-3.5 w-3.5 text-status-success-fg" strokeWidth={1.75} />
                  Supabase Live
                </>
              ) : (
                <>
                  <HardDrive className="h-3.5 w-3.5 text-accent" strokeWidth={1.75} />
                  Local Table · Connect Supabase
                </>
              )}
            </button>
          </div>

          {/* Table Actions */}
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleFileUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => setInsertOpen((v) => !v)}
              className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-semibold text-accent-fg transition hover:bg-accent-hover active:scale-[0.98]"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
              Insert Row
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-accent-fg transition hover:bg-accent-hover active:scale-[0.98]"
            >
              <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
              Import CSV
            </button>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-md border border-subtle bg-raised px-3 py-1.5 text-xs font-medium text-ink-primary transition hover:bg-raised active:scale-[0.98]"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" strokeWidth={1.75} />
              Template
            </button>
            <button
              type="button"
              onClick={handleExportTableCSV}
              className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-md border border-subtle bg-raised px-3 py-1.5 text-xs font-medium text-ink-primary transition hover:bg-raised active:scale-[0.98]"
            >
              <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
              Export
            </button>
            {isSupabaseConfigured && (
              <button
                type="button"
                onClick={syncStudentsFromSupabase}
                title="Sync from Supabase"
                className="flex min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] items-center justify-center rounded-md border border-subtle bg-raised p-1.5 text-ink-secondary transition hover:bg-raised hover:text-status-success-fg"
              >
                <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            )}
          </div>
        </div>

        {/* Insert Row Drawer */}
        <AnimatePresence>
          {insertOpen && (
            <motion.form
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              onSubmit={handleInsertSubmit}
              className="overflow-hidden border-b border-subtle bg-canvas px-4 py-4"
            >
              <div className="mb-3 flex items-center justify-between">
                <span className="font-mono text-xs font-semibold text-status-success-fg">
                  INSERT INTO public.students
                </span>
                <button
                  type="button"
                  onClick={() => setInsertOpen(false)}
                  className="rounded p-1 text-ink-secondary hover:bg-raised hover:text-ink-primary"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <input
                  type="text"
                  required
                  value={newRow.usn}
                  onChange={(e) => setNewRow({ ...newRow, usn: e.target.value.toUpperCase() })}
                  placeholder="USN (e.g. 3BR24CA088)"
                  className="min-h-[44px] rounded-md border border-subtle bg-surface px-3 py-2 font-mono text-base sm:text-xs uppercase text-ink-primary placeholder:text-ink-tertiary outline-none focus:border-accent"
                />
                <input
                  type="text"
                  required
                  value={newRow.name}
                  onChange={(e) => setNewRow({ ...newRow, name: e.target.value })}
                  placeholder="Student Full Name"
                  className="min-h-[44px] rounded-md border border-subtle bg-surface px-3 py-2 text-base sm:text-xs text-ink-primary placeholder:text-ink-tertiary outline-none focus:border-accent"
                />
                <select
                  value={newRow.gender}
                  onChange={(e) => setNewRow({ ...newRow, gender: e.target.value })}
                  className="min-h-[44px] rounded-md border border-subtle bg-surface px-3 py-2 text-base sm:text-xs text-ink-primary outline-none focus:border-accent"
                >
                  <option value="Male" className="bg-surface text-ink-primary">Male (Boys Pool)</option>
                  <option value="Female" className="bg-surface text-ink-primary">Female (Girls Pool)</option>
                </select>
                <select
                  value={newRow.department}
                  onChange={(e) => setNewRow({ ...newRow, department: e.target.value })}
                  className="min-h-[44px] rounded-md border border-subtle bg-surface px-3 py-2 text-base sm:text-xs text-ink-primary outline-none focus:border-accent"
                >
                  {DEPARTMENTS.map((d) => (
                    <option key={d} value={d} className="bg-surface text-ink-primary">
                      {d}
                    </option>
                  ))}
                </select>
                <input
                  type="email"
                  value={newRow.email}
                  onChange={(e) => setNewRow({ ...newRow, email: e.target.value })}
                  placeholder="College Email (auto if blank)"
                  className="min-h-[44px] rounded-md border border-subtle bg-surface px-3 py-2 text-base sm:text-xs text-ink-primary placeholder:text-ink-tertiary outline-none focus:border-accent"
                />
                <input
                  type="text"
                  value={newRow.password}
                  onChange={(e) => setNewRow({ ...newRow, password: e.target.value })}
                  placeholder="Password (default: bitm@123)"
                  className="min-h-[44px] rounded-md border border-subtle bg-surface px-3 py-2 font-mono text-base sm:text-xs text-ink-primary placeholder:text-ink-tertiary outline-none focus:border-accent"
                />
                <input
                  type="tel"
                  value={newRow.phone}
                  onChange={(e) => setNewRow({ ...newRow, phone: e.target.value })}
                  placeholder="Phone (+91 ...)"
                  className="min-h-[44px] rounded-md border border-subtle bg-surface px-3 py-2 font-mono text-base sm:text-xs text-ink-primary placeholder:text-ink-tertiary outline-none focus:border-accent"
                />
                <select
                  value={newRow.vehicleType}
                  onChange={(e) => setNewRow({ ...newRow, vehicleType: e.target.value })}
                  className="min-h-[44px] rounded-md border border-subtle bg-surface px-3 py-2 text-base sm:text-xs text-ink-primary outline-none focus:border-accent"
                >
                  <option value="None" className="bg-surface text-ink-primary">Vehicle: None</option>
                  <option value="Bike" className="bg-surface text-ink-primary">Vehicle: Bike</option>
                  <option value="Car" className="bg-surface text-ink-primary">Vehicle: Car</option>
                </select>
                <button
                  type="submit"
                  className="min-h-[44px] rounded-md bg-accent px-4 py-2 text-xs font-semibold text-accent-fg transition hover:bg-accent-hover active:scale-[0.98]"
                >
                  Save Row
                </button>
              </div>
            </motion.form>
          )}
        </AnimatePresence>

        {/* Filter & Bulk Selection Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle px-4 py-3">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-tertiary" strokeWidth={1.75} />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by USN, name, email, phone..."
                className="min-h-[44px] w-full rounded-md border border-subtle bg-canvas py-2 pl-8 pr-3 text-base sm:text-xs text-ink-primary placeholder:text-ink-tertiary outline-none focus:border-accent"
              />
            </div>

            <select
              value={genderFilter}
              onChange={(e) => setGenderFilter(e.target.value)}
              className="min-h-[44px] rounded-md border border-subtle bg-canvas px-2.5 py-2 text-base sm:text-xs font-medium text-ink-primary outline-none focus:border-accent"
            >
              <option value="ALL" className="bg-surface text-ink-primary">All Genders</option>
              <option value="Male" className="bg-surface text-ink-primary">Male (Boys)</option>
              <option value="Female" className="bg-surface text-ink-primary">Female (Girls)</option>
            </select>

            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="min-h-[44px] rounded-md border border-subtle bg-canvas px-2.5 py-2 text-base sm:text-xs font-medium text-ink-primary outline-none focus:border-accent"
            >
              <option value="ALL" className="bg-surface text-ink-primary">All Departments</option>
              {DEPARTMENTS.map((d) => (
                <option key={d} value={d} className="bg-surface text-ink-primary">
                  {d.split(' ')[0]}
                </option>
              ))}
            </select>
          </div>

          {selectedIds.length > 0 && (
            <button
              type="button"
              onClick={handleDeleteSelected}
              className="inline-flex items-center gap-1.5 rounded-md border border-subtle bg-status-danger-tint px-3 py-1.5 text-xs font-medium text-status-danger-fg transition"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              Delete Selected ({selectedIds.length})
            </button>
          )}
        </div>

        {/* Spreadsheet-Style Rows & Columns Grid */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-subtle bg-canvas font-mono text-[11px] font-medium text-ink-secondary">
                <th className="w-10 border-r border-divider px-3 py-2.5 text-center">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAll}
                    aria-label="Select all rows"
                    className="h-3.5 w-3.5 rounded border-subtle bg-canvas text-accent"
                  />
                </th>
                <th className="border-r border-divider px-3 py-2.5">
                  usn <span className="text-[9px] text-accent">PK</span>
                </th>
                <th className="border-r border-divider px-3 py-2.5">name</th>
                <th className="border-r border-divider px-3 py-2.5">gender</th>
                <th className="border-r border-divider px-3 py-2.5">department</th>
                <th className="border-r border-divider px-3 py-2.5">email</th>
                <th className="border-r border-divider px-3 py-2.5">password</th>
                <th className="border-r border-divider px-3 py-2.5">phone</th>
                <th className="border-r border-divider px-3 py-2.5">vehicle_type</th>
                <th className="border-r border-divider px-3 py-2.5">residence_type</th>
                <th className="border-r border-divider px-3 py-2.5">proctor</th>
                <th className="border-r border-divider px-3 py-2.5">parent_phone</th>
                <th className="border-r border-divider px-3 py-2.5">parent_email</th>
                <th className="px-3 py-2.5 text-right">actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-divider">
              {filteredStudents.length === 0 ? (
                <tr>
                  <td colSpan={14} className="px-4 py-10 text-center text-ink-secondary">
                    No student rows match your filter. Click <strong className="text-ink-primary">Insert Row</strong> or{' '}
                    <strong className="text-ink-primary">Import CSV</strong>.
                  </td>
                </tr>
              ) : (
                filteredStudents.map((s) => {
                  const isEditing = editingId === s.id;
                  const isChecked = selectedIds.includes(s.id);

                  return (
                    <tr
                      key={s.id}
                      onDoubleClick={() => !isEditing && startEditing(s)}
                      className={`transition ${
                        isEditing
                          ? 'bg-accent-tint'
                          : isChecked
                            ? 'bg-accent-tint'
                            : 'hover:bg-raised'
                      }`}
                    >
                      <td className="border-r border-divider px-3 py-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleRowSelect(s.id)}
                          aria-label={`Select ${s.usn}`}
                          className="h-3.5 w-3.5 rounded border-subtle bg-canvas text-accent"
                        />
                      </td>

                      {/* usn */}
                      <td className="border-r border-divider px-3 py-2.5 font-mono font-medium text-ink-primary tabular-nums">
                        {isEditing ? (
                          <input
                            value={editDraft.usn}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, usn: e.target.value.toUpperCase() })
                            }
                            className="w-28 rounded border border-accent bg-canvas px-2 py-1 font-mono text-xs text-ink-primary outline-none"
                          />
                        ) : (
                          s.usn
                        )}
                      </td>

                      {/* name */}
                      <td className="border-r border-divider px-3 py-2.5 font-medium text-ink-primary">
                        {isEditing ? (
                          <input
                            value={editDraft.name}
                            onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })}
                            className="w-36 rounded border border-accent bg-canvas px-2 py-1 text-xs text-ink-primary outline-none"
                          />
                        ) : (
                          s.name
                        )}
                      </td>

                      {/* gender */}
                      <td className="border-r border-divider px-3 py-2.5">
                        {isEditing ? (
                          <select
                            value={editDraft.gender}
                            onChange={(e) => setEditDraft({ ...editDraft, gender: e.target.value })}
                            className="rounded border border-accent bg-canvas px-2 py-1 text-xs text-ink-primary outline-none"
                          >
                            <option value="Male" className="bg-surface text-ink-primary">Male</option>
                            <option value="Female" className="bg-surface text-ink-primary">Female</option>
                          </select>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-md border border-subtle bg-canvas px-2 py-0.5 text-[10px] font-medium text-ink-secondary">
                            <span className={`h-1.5 w-1.5 rounded-full ${s.gender === 'Female' ? 'bg-status-warning' : 'bg-accent'}`} />
                            {s.gender}
                          </span>
                        )}
                      </td>

                      {/* department */}
                      <td className="border-r border-divider px-3 py-2.5 text-ink-secondary">
                        {isEditing ? (
                          <select
                            value={editDraft.department}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, department: e.target.value })
                            }
                            className="w-32 rounded border border-accent bg-canvas px-2 py-1 text-xs text-ink-primary outline-none"
                          >
                            {DEPARTMENTS.map((d) => (
                              <option key={d} value={d} className="bg-surface text-ink-primary">
                                {d}
                              </option>
                            ))}
                          </select>
                        ) : (
                          s.department.split(' ')[0]
                        )}
                      </td>

                      {/* email */}
                      <td className="border-r border-divider px-3 py-2.5 font-mono text-[11px] text-ink-secondary">
                        {isEditing ? (
                          <input
                            value={editDraft.email}
                            onChange={(e) => setEditDraft({ ...editDraft, email: e.target.value })}
                            className="w-44 rounded border border-accent bg-canvas px-2 py-1 font-mono text-xs text-ink-primary outline-none"
                          />
                        ) : (
                          s.email
                        )}
                      </td>

                      {/* password */}
                      <td className="border-r border-divider px-3 py-2.5 font-mono text-[11px] text-ink-secondary">
                        {isEditing ? (
                          <input
                            value={editDraft.password}
                            onChange={(e) => setEditDraft({ ...editDraft, password: e.target.value })}
                            className="w-24 rounded border border-accent bg-canvas px-2 py-1 font-mono text-xs text-ink-primary outline-none"
                          />
                        ) : (
                          s.password || 'bitm@123'
                        )}
                      </td>

                      {/* phone */}
                      <td className="border-r border-divider px-3 py-2.5 font-mono tabular-nums text-ink-secondary">
                        {isEditing ? (
                          <input
                            value={editDraft.phone}
                            onChange={(e) => setEditDraft({ ...editDraft, phone: e.target.value })}
                            className="w-32 rounded border border-accent bg-canvas px-2 py-1 font-mono text-xs text-ink-primary outline-none"
                          />
                        ) : (
                          s.phone || '—'
                        )}
                      </td>

                      {/* vehicle_type */}
                      <td className="border-r border-divider px-3 py-2.5 text-ink-secondary">
                        {isEditing ? (
                          <select
                            value={editDraft.vehicleType}
                            onChange={(e) => {
                              const vt = e.target.value;
                              setEditDraft({
                                ...editDraft,
                                vehicleType: vt,
                                residenceType: vt === 'None' ? 'Hosteller' : 'Day Scholar',
                              });
                            }}
                            className="rounded border border-accent bg-canvas px-2 py-1 text-xs text-ink-primary outline-none"
                          >
                            <option value="None" className="bg-surface text-ink-primary">None</option>
                            <option value="Bike" className="bg-surface text-ink-primary">Bike</option>
                            <option value="Car" className="bg-surface text-ink-primary">Car</option>
                          </select>
                        ) : (
                          <span className="font-medium">{s.vehicleType || 'None'}</span>
                        )}
                      </td>

                      {/* residence_type */}
                      <td className="border-r border-divider px-3 py-2.5">
                        <span className="inline-flex rounded-md border border-subtle bg-canvas px-2 py-0.5 text-[10px] font-medium text-ink-secondary">
                          {s.residenceType || ((s.vehicleType || 'None') === 'None' ? 'Hosteller' : 'Day Scholar')}
                        </span>
                      </td>

                      {/* proctor */}
                      <td className="border-r border-divider px-3 py-2.5">
                        {s.proctorName ? (
                          <span className="font-medium text-ink-primary">
                            {s.proctorName}
                          </span>
                        ) : (
                          <span className="text-ink-tertiary">Unassigned</span>
                        )}
                      </td>

                      {/* parent_phone */}
                      <td className="border-r border-divider px-3 py-2.5 font-mono text-[11px] tabular-nums">
                        {s.parentPhone ? (
                          <span
                            className={
                              s.parentPhone === '7483532168'
                                ? 'font-medium text-status-success-fg'
                                : 'text-ink-secondary'
                            }
                          >
                            {s.parentPhone}
                          </span>
                        ) : (
                          <span className="text-ink-tertiary">—</span>
                        )}
                      </td>

                      {/* parent_email */}
                      <td className="border-r border-divider px-3 py-2.5 font-mono text-[11px]">
                        {s.parentEmail ? (
                          <span className="text-ink-secondary">{s.parentEmail}</span>
                        ) : (
                          <span className="text-ink-tertiary">—</span>
                        )}
                      </td>

                      {/* actions */}
                      <td className="whitespace-nowrap px-3 py-2.5 text-right">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleSaveEdit(s.id)}
                              title="Save row"
                              className="rounded-md bg-accent p-1 text-accent-fg hover:bg-accent-hover"
                            >
                              <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              title="Cancel"
                              className="rounded-md border border-subtle bg-raised p-1 text-ink-secondary hover:bg-raised"
                            >
                              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => loginAsStudentRow(s)}
                              title={`Sign in as ${s.name}`}
                              className="inline-flex items-center gap-1 rounded-md border border-subtle bg-raised px-2 py-1 text-[11px] font-medium text-ink-primary transition hover:bg-raised"
                            >
                              <LogIn className="h-3 w-3" strokeWidth={1.75} />
                              Login
                            </button>
                            <button
                              type="button"
                              onClick={() => startEditing(s)}
                              title="Edit row"
                              className="rounded-md p-1 text-ink-secondary transition hover:bg-raised hover:text-ink-primary"
                            >
                              <Edit3 className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {/* Connect Real Supabase Guide Modal */}
      <AnimatePresence>
        {sqlModalOpen && (
          <div className="fixed inset-0 z-50 flex items-end justify-center p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:items-center sm:p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSqlModalOpen(false)}
              className="fixed inset-0 bg-scrim"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }}
              transition={{ duration: 0.15 }}
              className="relative z-10 mx-auto max-h-[88vh] w-[94vw] max-w-2xl overflow-y-auto rounded-lg border border-subtle bg-surface p-4 sm:p-5"
            >
              <div className="flex items-start justify-between gap-3 border-b border-subtle pb-4">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-md border border-subtle bg-raised text-status-success-fg">
                    <Cloud className="h-4 w-4" strokeWidth={1.75} />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-ink-primary">
                      Connect Live Supabase PostgreSQL Database
                    </h3>
                    <p className="text-xs text-ink-secondary">
                      RIDEX uses `@supabase/supabase-js` &amp; auto-syncs `public.students`
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setSqlModalOpen(false)}
                  className="rounded-md p-1 text-ink-secondary hover:bg-raised hover:text-ink-primary"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>

              <div className="mt-4 space-y-4 text-xs text-ink-secondary">
                <ol className="list-decimal space-y-2 pl-4">
                  <li>
                    Create a project at <strong className="text-ink-primary">supabase.com</strong> and open{' '}
                    <strong className="text-ink-primary">SQL Editor</strong>.
                  </li>
                  <li>
                    Paste and run the SQL below (full schema saved in{' '}
                    <code className="rounded bg-canvas px-1.5 py-0.5 font-mono text-ink-primary">
                      supabase/schema.sql
                    </code>
                    ):
                  </li>
                </ol>

                <div className="relative rounded-md border border-subtle bg-canvas p-4 font-mono text-[11px] text-status-success-fg">
                  <button
                    type="button"
                    onClick={handleCopySql}
                    className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-md border border-subtle bg-raised px-2.5 py-1 text-[11px] font-medium text-ink-primary hover:bg-raised"
                  >
                    {copiedSql ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 text-status-success-fg" strokeWidth={1.75} />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                        Copy SQL
                      </>
                    )}
                  </button>
                  <pre className="overflow-x-auto pr-20">{SUPABASE_SQL_SNIPPET}</pre>
                </div>

                <div className="rounded-md border border-subtle bg-canvas p-3.5">
                  <p className="font-semibold text-ink-primary">
                    Step 3: Add your Supabase API keys to <code className="font-mono">.env</code>
                  </p>
                  <pre className="mt-2 font-mono text-[11px] text-accent">
{`VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_KEY`}
                  </pre>
                  <p className="mt-1.5 text-[11px] text-ink-secondary">
                    Restart <code className="font-mono">npm run dev</code> to switch to live PostgreSQL sync.
                  </p>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
