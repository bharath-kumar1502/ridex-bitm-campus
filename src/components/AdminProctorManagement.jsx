import React, { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  UserCheck,
  Users,
  Plus,
  Search,
  Check,
  X,
  Clock,
  MapPin,
  Building2,
  Phone,
  Mail,
  ShieldAlert,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  ArrowRight,
  Filter,
  RefreshCw,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { DEPARTMENTS } from '../data/seedData';
import { formatDateShort, formatTime } from '../utils/formatters';

export default function AdminProctorManagement() {
  const {
    staff = [],
    students = [],
    proctorNotifications = [],
    parentSmsLogs = [],
    assignStudentsToProctor,
    unassignStudentFromProctor,
    addStaffMember,
    syncStudentsFromSupabase,
    addToast,
  } = useApp();

  // Assignment tool state
  const [selectedStaffId, setSelectedStaffId] = useState(staff[0]?.id || staff[0]?.staffId || '');
  const [selectedStudentIds, setSelectedStudentIds] = useState([]);
  const [studentSearch, setStudentSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [unassignedOnly, setUnassignedOnly] = useState(false);

  // New Staff Modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newStaffForm, setNewStaffForm] = useState({
    name: '',
    staffId: '',
    department: DEPARTMENTS[0],
    designation: 'Assistant Professor & Proctor',
    email: '',
    password: 'proctor@123',
    phone: '',
    cabin: '',
  });

  // Ensure selectedStaffId points to a valid staff
  const activeSelectedProctor = useMemo(() => {
    return (
      staff.find((s) => s.id === selectedStaffId || s.staffId === selectedStaffId) || staff[0] || null
    );
  }, [staff, selectedStaffId]);

  // Compute students per proctor map
  const proctorStudentCounts = useMemo(() => {
    const map = new Map();
    staff.forEach((st) => map.set(st.id, 0));
    students.forEach((stu) => {
      if (stu.proctorId) {
        const current = map.get(stu.proctorId) || 0;
        map.set(stu.proctorId, current + 1);
      }
    });
    return map;
  }, [staff, students]);

  // Filter students for assignment checklist
  const filterableStudents = useMemo(() => {
    return students.filter((stu) => {
      if (unassignedOnly && stu.proctorId) return false;
      if (deptFilter !== 'ALL' && stu.department !== deptFilter) return false;
      if (studentSearch.trim()) {
        const q = studentSearch.toLowerCase();
        const hay = `${stu.name} ${stu.usn} ${stu.department} ${stu.proctorName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [students, unassignedOnly, deptFilter, studentSearch]);

  const toggleStudentSelection = (id) => {
    setSelectedStudentIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const selectAllFiltered = () => {
    setSelectedStudentIds(filterableStudents.map((s) => s.id));
  };

  const clearSelected = () => {
    setSelectedStudentIds([]);
  };

  // Perform assignment of selected students to active proctor
  const handleAssignSelected = async () => {
    if (!activeSelectedProctor) {
      addToast('No Proctor Selected', 'Please select a proctor from the list.', 'warning');
      return;
    }
    if (selectedStudentIds.length === 0) {
      addToast('No Students Selected', 'Please select at least 1 student to assign.', 'warning');
      return;
    }

    const ok = await assignStudentsToProctor(
      activeSelectedProctor.id,
      selectedStudentIds,
      'BITM Admin'
    );
    if (ok) {
      setSelectedStudentIds([]);
    }
  };

  // Auto-distribute evenly across all M proctors
  const handleAutoDistributeEvenly = async () => {
    if (staff.length === 0) {
      addToast('No Proctors', 'Add staff proctors first.', 'error');
      return;
    }
    if (students.length === 0) {
      addToast('No Students', 'No students in database to distribute.', 'warning');
      return;
    }

    const staffIds = staff.map((s) => s.id);
    for (let i = 0; i < students.length; i++) {
      const assignedStaffId = staffIds[i % staffIds.length];
      await assignStudentsToProctor(assignedStaffId, [students[i].id], 'Admin Auto-Distribute');
    }
    addToast(
      'Even Distribution Complete',
      `Evenly distributed ${students.length} students across ${staff.length} proctors.`,
      'success'
    );
  };

  const handleCreateStaff = async (e) => {
    e.preventDefault();
    if (!newStaffForm.name.trim() || !newStaffForm.staffId.trim() || !newStaffForm.email.trim()) {
      addToast('Missing Fields', 'Name, Staff ID, and Email are required.', 'error');
      return;
    }
    await addStaffMember(newStaffForm);
    setAddModalOpen(false);
    setNewStaffForm({
      name: '',
      staffId: '',
      department: DEPARTMENTS[0],
      designation: 'Assistant Professor & Proctor',
      email: '',
      password: 'proctor@123',
      phone: '',
      cabin: '',
    });
  };

  const unassignedCount = students.filter((s) => !s.proctorId).length;

  return (
    <div className="space-y-5">
      {/* Top Bar & Quick Actions */}
      <div className="flex flex-col justify-between gap-4 rounded-lg border border-subtle bg-surface p-4 sm:p-5 md:flex-row md:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md border border-subtle bg-canvas px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-ink-secondary">
              BITM Administration
            </span>
            <span className="rounded-md border border-subtle bg-canvas px-2 py-0.5 text-[10px] font-medium text-status-success-fg">
              N-to-M Assignment Engine
            </span>
          </div>
          <h2 className="mt-1.5 text-base font-semibold  text-ink-primary sm:text-lg">
            Staff Proctoring &amp; Departure Alert Control
          </h2>
          <p className="mt-0.5 max-w-2xl text-xs text-ink-secondary">
            Assign N students to M proctors. Assigned faculty receive exit time and reason alerts on gate checkout.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setAddModalOpen(true)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-semibold text-accent-fg transition hover:bg-accent-hover active:scale-[0.98]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
            Add Staff
          </button>
          <button
            onClick={handleAutoDistributeEvenly}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-subtle bg-raised px-3.5 py-2 text-xs font-medium text-ink-primary transition hover:bg-raised active:scale-[0.98]"
          >
            <Sparkles className="h-3.5 w-3.5 text-accent" strokeWidth={1.75} />
            Auto-Distribute
          </button>
        </div>
      </div>

      {/* 4 Summary KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          {
            label: 'Staff Proctors',
            value: staff.length,
            sub: 'Active proctors (M)',
            icon: UserCheck,
            accent: 'text-accent',
          },
          {
            label: 'Total Students',
            value: students.length,
            sub: 'Enrolled (N)',
            icon: Users,
            accent: 'text-ink-secondary',
          },
          {
            label: 'Unassigned',
            value: unassignedCount,
            sub: unassignedCount === 0 ? 'All paired' : 'Needs assignment',
            icon: AlertCircle,
            accent: unassignedCount === 0 ? 'text-status-success-fg' : 'text-status-warning-fg',
          },
          {
            label: 'Exit Alerts',
            value: proctorNotifications.length,
            sub: 'Dispatched on exit',
            icon: Clock,
            accent: 'text-status-danger-fg',
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="flex items-center justify-between rounded-lg border border-subtle bg-surface p-4"
            >
              <div className="min-w-0 pr-2">
                <p className="truncate text-[11px] font-medium uppercase tracking-wider text-ink-secondary">
                  {card.label}
                </p>
                <p className="mt-1 font-mono text-2xl font-semibold text-ink-primary tabular-nums">
                  {card.value}
                </p>
                <p className="mt-0.5 truncate text-[11px] text-ink-tertiary">{card.sub}</p>
              </div>
              <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-subtle bg-raised ${card.accent}`}>
                <Icon className="h-4 w-4" strokeWidth={1.75} />
              </div>
            </div>
          );
        })}
      </div>

      {/* Interactive Tool: Assign N Students to M Proctors */}
      <div className="rounded-lg border border-subtle bg-surface p-4 sm:p-5">
        <div className="flex flex-col justify-between gap-4 border-b border-subtle pb-4 lg:flex-row lg:items-center">
          <div>
            <span className="rounded-md border border-subtle bg-canvas px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-accent">
              Assignment Tool
            </span>
            <h3 className="mt-1 text-sm font-semibold  text-ink-primary">
              Assign N Students to Any Proctor
            </h3>
            <p className="text-xs text-ink-secondary">
              Select a target faculty proctor, choose students, and apply pairing.
            </p>
          </div>

          {/* Target Proctor Picker */}
          <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <span className="shrink-0 text-xs font-medium text-ink-secondary">
                Target:
              </span>
              <select
                value={selectedStaffId}
                onChange={(e) => setSelectedStaffId(e.target.value)}
                className="min-h-[44px] min-w-0 flex-1 rounded-md border border-subtle bg-canvas px-3 py-2 text-base sm:text-xs font-medium text-ink-primary outline-none focus:border-accent sm:flex-initial"
              >
                {staff.map((st) => (
                  <option key={st.id} value={st.id} className="bg-surface text-ink-primary">
                    {st.name} ({st.staffId}) · {proctorStudentCounts.get(st.id) || 0} students
                  </option>
                ))}
              </select>
            </div>

            <button
              onClick={handleAssignSelected}
              disabled={selectedStudentIds.length === 0}
              className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md px-4 py-2 text-xs font-semibold transition active:scale-[0.98] ${
                selectedStudentIds.length > 0
                  ? 'bg-accent text-accent-fg hover:bg-accent-hover'
                  : 'cursor-not-allowed border border-subtle bg-raised text-ink-tertiary'
              }`}
            >
              <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
              Assign {selectedStudentIds.length} to {activeSelectedProctor?.name?.split(' ')[0] || 'Proctor'}
            </button>
          </div>
        </div>

        {/* Student Checklist Filters */}
        <div className="mt-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-tertiary" strokeWidth={1.75} />
                <input
                  type="text"
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Search students..."
                  className="min-h-[44px] w-full rounded-md border border-subtle bg-canvas py-2 pl-8 pr-3 text-base sm:text-xs text-ink-primary placeholder:text-ink-tertiary outline-none focus:border-accent"
                />
              </div>

              <select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="min-h-[44px] rounded-md border border-subtle bg-canvas px-3 py-2 text-base sm:text-xs font-medium text-ink-primary outline-none focus:border-accent"
              >
                <option value="ALL" className="bg-surface text-ink-primary">All Departments</option>
                {DEPARTMENTS.map((d) => (
                  <option key={d} value={d} className="bg-surface text-ink-primary">
                    {d}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setUnassignedOnly((v) => !v)}
                className={`min-h-[44px] rounded-md border px-3 py-2 text-xs font-medium transition ${
                  unassignedOnly
                    ? 'border-subtle bg-status-warning-tint text-status-warning-fg'
                    : 'border-subtle bg-raised text-ink-secondary hover:bg-raised'
                }`}
              >
                {unassignedOnly ? 'Unassigned Only' : 'Show All'}
              </button>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <span className="font-mono text-ink-secondary tabular-nums">
                {selectedStudentIds.length}/{filterableStudents.length} selected
              </span>
              <button
                type="button"
                onClick={selectAllFiltered}
                className="min-h-[40px] sm:min-h-[32px] rounded-md border border-subtle bg-raised px-3 py-1 font-medium text-ink-primary hover:bg-raised"
              >
                Select All
              </button>
              {selectedStudentIds.length > 0 && (
                <button
                  type="button"
                  onClick={clearSelected}
                  className="min-h-[40px] sm:min-h-[32px] rounded-md border border-subtle bg-status-danger-tint px-3 py-1 font-medium text-status-danger-fg"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {/* Student Grid Checklist */}
          <div className="grid max-h-72 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
            {filterableStudents.map((stu) => {
              const isSelected = selectedStudentIds.includes(stu.id);
              const isAssignedToTarget = stu.proctorId === activeSelectedProctor?.id;
              return (
                <div
                  key={stu.id}
                  onClick={() => toggleStudentSelection(stu.id)}
                  className={`flex cursor-pointer items-center justify-between rounded-md border p-2.5 transition select-none ${
                    isSelected
                      ? 'border-accent bg-accent-tint'
                      : 'border-subtle bg-canvas hover-border'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5 pr-2">
                    <div
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                        isSelected
                          ? 'border-accent bg-accent text-accent-fg'
                          : 'border-subtle bg-surface'
                      }`}
                    >
                      {isSelected && <Check className="h-3 w-3" strokeWidth={2.5} />}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-ink-primary">
                        {stu.name}
                      </p>
                      <p className="font-mono text-[11px] text-ink-secondary tabular-nums">
                        {stu.usn} · {stu.department.split(' ')[0]}
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    {stu.proctorName ? (
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                          isAssignedToTarget
                            ? 'border border-accent bg-accent-tint text-accent'
                            : 'border border-subtle bg-surface text-ink-secondary'
                        }`}
                      >
                        {isAssignedToTarget ? 'Current' : stu.proctorName.split(' ')[0]}
                      </span>
                    ) : (
                      <span className="rounded border border-subtle bg-status-warning-tint px-1.5 py-0.5 text-[10px] font-medium text-status-warning-fg">
                        Unassigned
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Staff Proctors Directory */}
      <div className="overflow-hidden rounded-lg border border-subtle bg-surface">
        <div className="border-b border-subtle px-4 py-3">
          <h3 className="text-sm font-semibold  text-ink-primary">
            Faculty Proctors &amp; Assigned Students
          </h3>
          <p className="text-xs text-ink-secondary">
            Overview of all M proctors, contact details, and assigned proctorees
          </p>
        </div>

        <div className="divide-y divide-divider">
          {staff.map((st) => {
            const myStudents = students.filter(
              (s) => s.proctorId === st.id || s.proctorId === st.staffId
            );
            return (
              <div
                key={st.id}
                className="flex flex-col justify-between gap-4 p-4 transition hover:bg-raised"
              >
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-subtle bg-raised font-mono text-xs font-semibold text-ink-primary">
                      {st.name?.slice(0, 2).toUpperCase() || 'ST'}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-sm font-semibold text-ink-primary">{st.name}</h4>
                        <span className="font-mono text-xs font-medium text-accent tabular-nums">
                          {st.staffId}
                        </span>
                      </div>
                      <p className="text-xs text-ink-secondary">
                        {st.designation} · {st.department}
                        {st.cabin ? ` · Cabin ${st.cabin}` : ''}
                        {st.phone ? ` · ${st.phone}` : ''} · {st.email}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <span className="rounded-md border border-subtle bg-canvas px-2.5 py-1 font-mono text-xs font-medium text-ink-primary tabular-nums">
                      {myStudents.length} Students
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedStaffId(st.id);
                        window.scrollTo({ top: 380, behavior: 'smooth' });
                      }}
                      className="min-h-[44px] rounded-md border border-subtle bg-raised px-3 py-1.5 text-xs font-medium text-ink-primary transition hover:bg-raised active:scale-[0.98]"
                    >
                      Select Target
                    </button>
                  </div>
                </div>

                {myStudents.length === 0 ? (
                  <p className="text-xs text-ink-tertiary">No students assigned yet.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {myStudents.map((s) => (
                      <span
                        key={s.id}
                        className="inline-flex items-center gap-1 rounded-md border border-subtle bg-canvas px-2 py-1 text-xs text-ink-primary"
                      >
                        <span>{s.name}</span>
                        <span className="font-mono text-[11px] text-ink-secondary tabular-nums">({s.usn})</span>
                        <button
                          type="button"
                          onClick={() => unassignStudentFromProctor(s.id)}
                          title="Unassign"
                          className="rounded p-0.5 text-ink-secondary hover:bg-status-danger-tint hover:text-status-danger-fg"
                        >
                          <X className="h-3 w-3" strokeWidth={1.75} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Campus Exit Alerts Audit Log */}
      <div className="overflow-hidden rounded-lg border border-subtle bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle px-4 py-3">
          <div>
            <h3 className="text-sm font-semibold  text-ink-primary">
              Campus Departure Audit Trail
            </h3>
            <p className="text-xs text-ink-secondary">
              History of gate departure alerts dispatched to faculty advisors
            </p>
          </div>
          <span className="rounded-md border border-subtle bg-canvas px-2.5 py-1 font-mono text-xs font-medium text-ink-primary tabular-nums">
            {proctorNotifications.length} Alerts
          </span>
        </div>

        {proctorNotifications.length === 0 ? (
          <div className="py-8 text-center text-xs text-ink-secondary">
            No departure notifications dispatched yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-subtle bg-canvas font-mono text-[11px] font-medium text-ink-secondary">
                  <th className="px-4 py-2.5">Exit Time</th>
                  <th className="px-4 py-2.5">Student</th>
                  <th className="px-4 py-2.5">Notified Proctor</th>
                  <th className="px-4 py-2.5">Reason</th>
                  <th className="px-4 py-2.5">Destination</th>
                  <th className="px-4 py-2.5">Return Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-divider">
                {proctorNotifications.map((notif) => {
                  const proctor = staff.find((s) => s.id === notif.staffId);
                  return (
                    <tr key={notif.id} className="hover:bg-raised">
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-ink-secondary tabular-nums">
                        {formatTime(notif.exitTime)} ({formatDateShort(notif.exitTime)})
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="font-medium text-ink-primary">{notif.studentName}</span>{' '}
                        <span className="font-mono text-[11px] text-ink-secondary tabular-nums">
                          ({notif.studentUsn})
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-medium text-ink-primary">
                        {proctor ? proctor.name : notif.staffId}
                      </td>
                      <td className="px-4 py-2.5 text-ink-secondary">{notif.reason}</td>
                      <td className="px-4 py-2.5 text-ink-secondary">{notif.destination || '—'}</td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <span className="inline-flex items-center gap-1.5 rounded-md border border-subtle bg-canvas px-2 py-0.5 font-mono text-[10px] font-medium text-ink-secondary tabular-nums">
                          <span className={`h-1.5 w-1.5 rounded-full ${notif.notReturningToday ? 'bg-status-warning' : 'bg-ink-tertiary'}`} />
                          {notif.notReturningToday
                            ? 'FINAL EXIT'
                            : `EXP ${notif.expectedReturnTime || 'Today'}`}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Parent Email Dispatch Audit Trail */}
      <div className="overflow-hidden rounded-lg border border-subtle bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle px-4 py-3">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold  text-ink-primary">
                Parent Email Departure Audit Trail
              </h3>
              <span className="rounded-md border border-subtle bg-canvas px-2 py-0.5 text-[10px] font-medium text-status-success-fg">
                Brevo Automated Email
              </span>
            </div>
            <p className="text-xs text-ink-secondary">
              Exit email alerts sent to parents when Security approves campus checkout
            </p>
          </div>
          <span className="rounded-md border border-subtle bg-canvas px-2.5 py-1 font-mono text-xs font-medium text-ink-primary tabular-nums">
            {parentSmsLogs.length} Emails
          </span>
        </div>

        {parentSmsLogs.length === 0 ? (
          <div className="py-8 text-center text-xs text-ink-secondary">
            No parent exit emails dispatched yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-subtle bg-canvas font-mono text-[11px] font-medium text-ink-secondary">
                  <th className="px-4 py-2.5">Exit Time</th>
                  <th className="px-4 py-2.5">Student</th>
                  <th className="px-4 py-2.5">Parent</th>
                  <th className="px-4 py-2.5">Recipient Email</th>
                  <th className="px-4 py-2.5">Gate</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-divider">
                {parentSmsLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-raised">
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-ink-secondary tabular-nums">
                      {formatTime(log.exitTime)} ({formatDateShort(log.exitTime)})
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <span className="font-medium text-ink-primary">{log.studentName}</span>{' '}
                      <span className="font-mono text-[11px] text-ink-secondary tabular-nums">
                        ({log.studentUsn})
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-ink-secondary">
                      {log.recipientName} ({log.recipientRelation || 'Parent'})
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-ink-primary">
                      {log.recipientEmail || log.recipientPhone}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-ink-secondary">
                      {log.gateCheckpoint || 'Main Gate #1'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <span className="inline-flex items-center gap-1 rounded-md border border-subtle bg-canvas px-2 py-0.5 font-mono text-[10px] font-medium text-status-success-fg">
                        <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />
                        {log.status}
                      </span>
                    </td>
                    <td className="max-w-xs truncate px-4 py-2.5 font-mono text-[11px] text-ink-secondary" title={log.messageBody}>
                      {log.messageBody}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal: Add New Staff Proctor */}
      <AnimatePresence>
        {addModalOpen && (
          <div className="fixed inset-0 z-50 flex items-end justify-center p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:items-center sm:p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setAddModalOpen(false)}
              className="fixed inset-0 bg-scrim"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.98, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.98, y: 8 }}
              transition={{ duration: 0.15 }}
              className="relative z-10 mx-auto max-h-[88vh] w-[94vw] max-w-lg overflow-y-auto rounded-lg border border-subtle bg-surface p-4 sm:p-5"
            >
              <div className="flex items-start justify-between border-b border-subtle pb-3.5">
                <div>
                  <h3 className="text-sm font-semibold text-ink-primary">
                    Register New Staff Member as Proctor
                  </h3>
                  <p className="text-xs text-ink-secondary">
                    Creates row in public.staff and grants faculty proctoring access
                  </p>
                </div>
                <button
                  onClick={() => setAddModalOpen(false)}
                  className="flex h-10 w-10 items-center justify-center rounded-md text-ink-secondary hover:bg-raised hover:text-ink-primary"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>

              <form onSubmit={handleCreateStaff} className="mt-4 space-y-3 text-xs">
                <div>
                  <label className="block font-medium text-ink-secondary">
                    Full Name (with Title)
                  </label>
                  <input
                    type="text"
                    required
                    value={newStaffForm.name}
                    onChange={(e) => setNewStaffForm({ ...newStaffForm, name: e.target.value })}
                    placeholder="e.g. Dr. Ramesh Chander"
                    className="mt-1 min-h-[44px] w-full rounded-md border border-subtle bg-canvas px-3 py-2 text-base sm:text-xs text-ink-primary placeholder:text-ink-tertiary outline-none focus:border-accent"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block font-medium text-ink-secondary">
                      Staff ID
                    </label>
                    <input
                      type="text"
                      required
                      value={newStaffForm.staffId}
                      onChange={(e) =>
                        setNewStaffForm({ ...newStaffForm, staffId: e.target.value.toUpperCase() })
                      }
                      placeholder="STF-BITM-006"
                      className="mt-1 min-h-[44px] w-full rounded-md border border-subtle bg-canvas px-3 py-2 font-mono text-base sm:text-xs text-ink-primary placeholder:text-ink-tertiary outline-none focus:border-accent"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-ink-secondary">
                      Department
                    </label>
                    <select
                      value={newStaffForm.department}
                      onChange={(e) =>
                        setNewStaffForm({ ...newStaffForm, department: e.target.value })
                      }
                      className="mt-1 min-h-[44px] w-full rounded-md border border-subtle bg-canvas px-3 py-2 text-base sm:text-xs text-ink-primary outline-none focus:border-accent"
                    >
                      {DEPARTMENTS.map((d) => (
                        <option key={d} value={d} className="bg-surface text-ink-primary">
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block font-medium text-ink-secondary">
                      College Email
                    </label>
                    <input
                      type="email"
                      required
                      value={newStaffForm.email}
                      onChange={(e) => setNewStaffForm({ ...newStaffForm, email: e.target.value })}
                      placeholder="r.chander@bitm.edu.in"
                      className="mt-1 min-h-[44px] w-full rounded-md border border-subtle bg-canvas px-3 py-2 text-base sm:text-xs text-ink-primary placeholder:text-ink-tertiary outline-none focus:border-accent"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-ink-secondary">
                      Login Password
                    </label>
                    <input
                      type="text"
                      value={newStaffForm.password}
                      onChange={(e) =>
                        setNewStaffForm({ ...newStaffForm, password: e.target.value })
                      }
                      placeholder="proctor@123"
                      className="mt-1 min-h-[44px] w-full rounded-md border border-subtle bg-canvas px-3 py-2 font-mono text-base sm:text-xs text-ink-primary placeholder:text-ink-tertiary outline-none focus:border-accent"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block font-medium text-ink-secondary">
                      Phone Number
                    </label>
                    <input
                      type="text"
                      value={newStaffForm.phone}
                      onChange={(e) => setNewStaffForm({ ...newStaffForm, phone: e.target.value })}
                      placeholder="+91 94481 00000"
                      className="mt-1 min-h-[44px] w-full rounded-md border border-subtle bg-canvas px-3 py-2 font-mono text-base sm:text-xs text-ink-primary placeholder:text-ink-tertiary outline-none focus:border-accent"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-ink-secondary">
                      Cabin Location
                    </label>
                    <input
                      type="text"
                      value={newStaffForm.cabin}
                      onChange={(e) => setNewStaffForm({ ...newStaffForm, cabin: e.target.value })}
                      placeholder="Block B, Room 104"
                      className="mt-1 min-h-[44px] w-full rounded-md border border-subtle bg-canvas px-3 py-2 text-base sm:text-xs text-ink-primary placeholder:text-ink-tertiary outline-none focus:border-accent"
                    />
                  </div>
                </div>

                <div className="mt-4 flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setAddModalOpen(false)}
                    className="min-h-[44px] rounded-md border border-subtle bg-raised px-4 py-2 font-medium text-ink-primary hover:bg-raised"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="min-h-[44px] rounded-md bg-accent px-4 py-2 font-semibold text-accent-fg transition hover:bg-accent-hover active:scale-[0.98]"
                  >
                    Save &amp; Register Proctor
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  );
}
