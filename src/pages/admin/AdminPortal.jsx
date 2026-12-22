import React, { useState, useMemo } from 'react';
import {
  FileSpreadsheet,
  Search,
  Download,
  LogOut,
  Car,
  Database,
  LayoutDashboard,
  UserCheck,
  Mail,
  ArrowUpDown,
  ShieldAlert,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { CHECKOUT_REASONS } from '../../data/seedData';
import StudentDatabaseTable from '../../components/StudentDatabaseTable';
import AdminProctorManagement from '../../components/AdminProctorManagement';
import AdminRideSafetyPanel from '../../components/AdminRideSafetyPanel';
import {
  exportToCSV,
  formatDateShort,
  formatTime,
  formatTime24To12,
  getTodayISO,
} from '../../utils/formatters';
import {
  Screen,
  Card,
  Stat,
  StatusBadge,
  Button,
  SegmentedControl,
} from '../../components/ui';

const ADMIN_LOG_PAGE_SIZE = 20;

export default function AdminPortal() {
  const {
    gatePasses,
    rideRequests,
    students,
    staff = [],
    dbCounts,
    proctorNotifications = [],
    parentSmsLogs = [],
    addToast,
    setActiveTab,
  } = useApp();

  const [adminView, setAdminView] = useState('overview'); // 'overview' | 'database' | 'proctors'
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [reasonFilter, setReasonFilter] = useState('ALL');
  const [dateFilter, setDateFilter] = useState('');
  const [sortCol, setSortCol] = useState('date');
  const [sortDir, setSortDir] = useState('desc');
  const [page, setPage] = useState(0);

  const today = getTodayISO();

  const checkoutsToday = gatePasses.filter((p) => p.date === today).length;
  const currentlyOffCampus = gatePasses.filter(
    (p) => p.status === 'APPROVED' && !p.notReturningToday
  ).length;
  const pendingGateCount = gatePasses.filter((p) => p.status === 'PENDING').length;
  const returnedTodayCount = gatePasses.filter(
    (p) => p.date === today && p.status === 'RETURNED'
  ).length;
  const openRideRequests = rideRequests.filter((r) => r.status === 'OPEN').length;
  const matchedRidesCount = rideRequests.filter((r) => r.status === 'ACCEPTED').length;
  const completedRidesCount = rideRequests.filter((r) => r.status === 'COMPLETED').length;

  const smsLogByPassId = useMemo(() => {
    const map = new Map();
    parentSmsLogs.forEach((log) => {
      if (log?.gatePassId && !map.has(log.gatePassId)) {
        map.set(log.gatePassId, log);
      }
    });
    return map;
  }, [parentSmsLogs]);

  const filteredLogs = useMemo(() => {
    const list = gatePasses.filter((pass) => {
      if (statusFilter !== 'ALL' && pass.status !== statusFilter) return false;
      if (reasonFilter !== 'ALL' && pass.reason !== reasonFilter) return false;
      if (dateFilter && pass.date !== dateFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${pass.id} ${pass.studentName} ${pass.usn} ${pass.department} ${pass.destination} ${pass.reason}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      let cmp = 0;
      if (sortCol === 'student') {
        cmp = String(a.studentName).localeCompare(String(b.studentName));
      } else if (sortCol === 'status') {
        cmp = String(a.status).localeCompare(String(b.status));
      } else {
        const ta = new Date(a.requestedAt || a.date || 0).getTime();
        const tb = new Date(b.requestedAt || b.date || 0).getTime();
        cmp = ta - tb;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [gatePasses, statusFilter, reasonFilter, dateFilter, searchQuery, sortCol, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / ADMIN_LOG_PAGE_SIZE));
  const pagedLogs = filteredLogs.slice(
    page * ADMIN_LOG_PAGE_SIZE,
    page * ADMIN_LOG_PAGE_SIZE + ADMIN_LOG_PAGE_SIZE
  );

  const toggleSort = (col) => {
    if (sortCol === col) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortCol(col);
      setSortDir('asc');
    }
  };

  const reasonStats = useMemo(() => {
    const counts = CHECKOUT_REASONS.map((r) => ({
      reason: r.label,
      count: gatePasses.filter((p) => p.reason === r.id).length,
    }));
    const max = Math.max(1, ...counts.map((c) => c.count));
    return counts.map((c) => ({ ...c, pct: Math.round((c.count / max) * 100) }));
  }, [gatePasses]);

  const handleExportCSV = () => {
    const headers = [
      'Pass ID',
      'Date',
      'Student Name',
      'USN',
      'Department',
      'Phone',
      'Reason',
      'Destination',
      'Status',
      'Requested At',
      'Exit Time',
      'Expected Return',
      'Actual Return Time',
      'Return Verified By Security',
      'Approved By',
      'Parent Email Status',
      'Email Sent At',
    ];
    const rows = filteredLogs.map((p) => [
      p.id,
      p.date,
      p.studentName,
      p.usn,
      p.department,
      p.phone,
      p.reason,
      p.destination,
      p.status,
      p.requestedAt || '',
      p.exitTime || '',
      p.notReturningToday ? 'Not Returning Today' : p.expectedReturnTime || '',
      p.notReturningToday ? 'Not Required' : p.returnTime || '',
      p.notReturningToday ? 'Not Required' : p.returnVerifiedBySecurity ? 'Yes' : 'No',
      p.approvedBy || '',
      p.emailAlertStatus || p.smsStatus || smsLogByPassId.get(p.id)?.status || '',
      p.emailSentAt || p.smsSentAt || smsLogByPassId.get(p.id)?.createdAt || '',
    ]);
    exportToCSV(`ridex-bitm-checkout-logs-${today}.csv`, headers, rows);
    addToast('CSV Exported', `Downloaded ${filteredLogs.length} records.`, 'success');
  };

  const resetFilters = () => {
    setSearchQuery('');
    setStatusFilter('ALL');
    setReasonFilter('ALL');
    setDateFilter('');
    setPage(0);
  };

  return (
    <Screen className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          ariaLabel="Admin views"
          value={adminView}
          onChange={setAdminView}
          options={[
            { value: 'overview', label: 'Checkout & KPIs', icon: LayoutDashboard },
            {
              value: 'database',
              label: 'Student Table',
              count: dbCounts?.students ?? students.length,
              icon: Database,
            },
            { value: 'proctors', label: 'Proctors', count: staff.length, icon: UserCheck },
            { value: 'safety', label: 'Ride Safety', icon: ShieldAlert },
          ]}
        />
      </div>

      {adminView === 'database' ? (
        <StudentDatabaseTable />
      ) : adminView === 'proctors' ? (
        <AdminProctorManagement />
      ) : adminView === 'safety' ? (
        <AdminRideSafetyPanel addToast={addToast} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat
              label="Checkouts Today"
              value={checkoutsToday}
              sub={`${gatePasses.length} total`}
              icon={FileSpreadsheet}
              tone="accent"
            />
            <Stat
              label="Off-Campus Now"
              value={currentlyOffCampus}
              sub="Active approved exits"
              icon={LogOut}
              tone="default"
            />
            <Stat
              label="Ride Pool Active"
              value={openRideRequests + matchedRidesCount}
              sub={`${openRideRequests} open · ${matchedRidesCount} matched`}
              icon={Car}
              tone="success"
              onClick={() => setActiveTab('rides')}
            />
            <Stat
              label="Alerts Dispatched"
              value={proctorNotifications.length + parentSmsLogs.length}
              sub={`${proctorNotifications.length} proctor · ${parentSmsLogs.length} email`}
              icon={Mail}
              tone="default"
              onClick={() => setAdminView('proctors')}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-12">
            <Card padding="lg" className="lg:col-span-6">
              <h3 className="text-[15px] font-semibold text-ink-primary">
                Checkout Reasons Distribution
              </h3>
              <p className="mt-0.5 text-[13px] text-ink-secondary">
                Breakdown across digital gate passes
              </p>
              <div className="mt-4 space-y-3">
                {reasonStats.map((item) => (
                  <div key={item.reason} className="space-y-1">
                    <div className="flex items-center justify-between text-[13px]">
                      <span className="font-medium text-ink-primary">{item.reason}</span>
                      <span className="font-mono text-ink-secondary tabular-nums">{item.count}</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded bg-raised">
                      <div
                        className="h-full rounded bg-accent"
                        style={{ width: `${Math.max(4, item.pct)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            <Card padding="lg" className="lg:col-span-6">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-[15px] font-semibold text-ink-primary">
                    Operations Summary
                  </h3>
                  <p className="mt-0.5 text-[13px] text-ink-secondary">Live RIDEX metrics</p>
                </div>
                <Button variant="secondary" size="sm" onClick={() => setActiveTab('rides')}>
                  Open Ride Pool
                </Button>
              </div>
              <dl className="mt-4 divide-y divide-divider text-[13px]">
                {[
                  { label: 'Open Ride Requests', value: `${openRideRequests} waiting` },
                  {
                    label: 'Matched Car & Bike Pools',
                    value: `${matchedRidesCount} active · ${completedRidesCount} done`,
                  },
                  { label: 'Pending Gate Passes', value: `${pendingGateCount} passes` },
                  { label: 'Returns Verified Today', value: `${returnedTodayCount} returned` },
                  {
                    label: 'Alerts Dispatched',
                    value: `${parentSmsLogs.length} email · ${proctorNotifications.length} proctor`,
                  },
                ].map((row) => (
                  <div key={row.label} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                    <dt className="text-ink-secondary">{row.label}</dt>
                    <dd className="font-mono text-[12px] text-ink-primary tabular-nums">{row.value}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          </div>

          <Card className="overflow-hidden">
            <div className="space-y-4 border-b border-subtle p-4 lg:p-5">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-[15px] font-semibold text-ink-primary">
                    Digital Checkout &amp; Mobility Log
                  </h2>
                  <p className="text-[12px] text-ink-secondary">
                    Showing <span className="font-mono tabular-nums">{filteredLogs.length}</span> of{' '}
                    <span className="font-mono tabular-nums">{gatePasses.length}</span> records
                  </p>
                </div>
                <Button variant="primary" size="sm" onClick={handleExportCSV}>
                  <Download className="h-4 w-4" strokeWidth={1.75} />
                  Export CSV ({filteredLogs.length})
                </Button>
              </div>

              <div className="grid gap-2.5 md:grid-cols-12">
                <div className="relative md:col-span-4">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-tertiary"
                    strokeWidth={1.75}
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setPage(0);
                    }}
                    placeholder="Search USN, name, pass ID..."
                    className="min-h-[44px] lg:min-h-[36px] w-full rounded-lg border border-subtle bg-canvas pl-9 pr-3 text-[13px] text-ink-primary placeholder:text-ink-tertiary outline-none"
                  />
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setPage(0);
                  }}
                  aria-label="Filter by status"
                  className="min-h-[44px] lg:min-h-[36px] rounded-lg border border-subtle bg-canvas px-3 text-[13px] text-ink-primary outline-none md:col-span-3"
                >
                  <option value="ALL" className="bg-surface">All Statuses</option>
                  <option value="PENDING" className="bg-surface">Pending</option>
                  <option value="APPROVED" className="bg-surface">Approved (Off-Campus)</option>
                  <option value="RETURNED" className="bg-surface">Returned</option>
                  <option value="REJECTED" className="bg-surface">Rejected</option>
                </select>
                <select
                  value={reasonFilter}
                  onChange={(e) => {
                    setReasonFilter(e.target.value);
                    setPage(0);
                  }}
                  aria-label="Filter by reason"
                  className="min-h-[44px] lg:min-h-[36px] rounded-lg border border-subtle bg-canvas px-3 text-[13px] text-ink-primary outline-none md:col-span-3"
                >
                  <option value="ALL" className="bg-surface">All Reasons</option>
                  {CHECKOUT_REASONS.map((r) => (
                    <option key={r.id} value={r.id} className="bg-surface">
                      {r.label}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={dateFilter}
                  onChange={(e) => {
                    setDateFilter(e.target.value);
                    setPage(0);
                  }}
                  aria-label="Filter by date"
                  className="min-h-[44px] lg:min-h-[36px] rounded-lg border border-subtle bg-canvas px-2.5 font-mono text-[12px] text-ink-primary outline-none md:col-span-2"
                />
              </div>

              {(searchQuery || statusFilter !== 'ALL' || reasonFilter !== 'ALL' || dateFilter) && (
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-ink-secondary">Filters active</span>
                  <button type="button" onClick={resetFilters} className="font-medium text-accent">
                    Clear filters
                  </button>
                </div>
              )}
              <div className="mt-4 space-y-3">
                {reasonStats.map((item) => (
                  <div key={item.reason} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-ink-primary">{item.reason}</span>
                      <span className="font-mono font-medium text-ink-primary tabular-nums">
                        {item.count}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-sm bg-raised">
                      <div
                        className="h-full rounded-sm bg-accent transition-all duration-500"
                        style={{ width: `${Math.max(6, item.pct)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {pagedLogs.length === 0 ? (
              <p className="p-8 text-center text-[13px] text-ink-secondary">
                No checkout logs match your filters.
              </p>
            ) : (
              <>
                {/* Base / md stacked 56px rows (never horizontal-scroll the page) */}
                <div className="divide-y divide-divider lg:hidden">
                  {pagedLogs.map((pass) => (
                    <div key={pass.id} className="min-h-[56px] space-y-1.5 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-[14px] font-semibold text-ink-primary">
                            {pass.studentName}
                          </p>
                          <p className="select-text font-mono text-[12px] text-ink-secondary tabular-nums">
                            {pass.usn} · {pass.id}
                          </p>
                        </div>
                        <StatusBadge
                          label={pass.status}
                          tone={
                            pass.status === 'APPROVED'
                              ? 'success'
                              : pass.status === 'REJECTED'
                                ? 'danger'
                                : 'accent'
                          }
                        />
                      </div>
                      <p className="text-[12px] text-ink-secondary">
                        {pass.reason} · {pass.destination}
                      </p>
                      <p className="font-mono text-[12px] text-ink-tertiary tabular-nums">
                        Exit: {formatTime(pass.exitTime)} ·{' '}
                        {pass.notReturningToday
                          ? 'FINAL EXIT'
                          : `Due: ${formatTime24To12(pass.expectedReturnTime)}`}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Desktop sticky sortable table */}
                <div className="hidden max-h-[520px] overflow-auto lg:block">
                  <table className="w-full text-left text-[13px]">
                    <thead className="sticky top-0 z-10 border-b border-subtle bg-surface text-[12px] font-medium text-ink-secondary">
                      <tr>
                        <th className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => toggleSort('date')}
                            className="inline-flex items-center gap-1 hover-text"
                          >
                            Pass ID / Date
                            <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                        </th>
                        <th className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => toggleSort('student')}
                            className="inline-flex items-center gap-1 hover-text"
                          >
                            Student &amp; USN
                            <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                        </th>
                        <th className="px-4 py-3">Reason &amp; Destination</th>
                        <th className="px-4 py-3">Exit / Exp. Return</th>
                        <th className="px-4 py-3">Actual Return</th>
                        <th className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => toggleSort('status')}
                            className="inline-flex items-center gap-1 hover-text"
                          >
                            Status
                            <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-divider">
                      {pagedLogs.map((pass) => (
                        <tr key={pass.id} className="h-[44px] hover-surface">
                          <td className="px-4 py-2.5">
                            <p className="select-text font-mono font-medium text-ink-primary tabular-nums">
                              {pass.id}
                            </p>
                            <p className="font-mono text-[12px] text-ink-tertiary tabular-nums">
                              {formatDateShort(pass.date)}
                            </p>
                          </td>
                          <td className="px-4 py-2.5">
                            <p className="font-medium text-ink-primary">{pass.studentName}</p>
                            <p className="select-text font-mono text-[12px] text-ink-secondary tabular-nums">
                              {pass.usn}
                            </p>
                          </td>
                          <td className="px-4 py-2.5">
                            <p className="font-medium text-ink-primary">{pass.reason}</p>
                            <p className="max-w-xs truncate text-[12px] text-ink-secondary">
                              {pass.destination}
                            </p>
                          </td>
                          <td className="px-4 py-2.5 font-mono text-[12px] tabular-nums">
                            <p className="text-ink-primary">Exit: {formatTime(pass.exitTime)}</p>
                            <p className="text-ink-tertiary">
                              {pass.notReturningToday
                                ? 'FINAL'
                                : `Due: ${formatTime24To12(pass.expectedReturnTime)}`}
                            </p>
                          </td>
                          <td className="px-4 py-2.5 font-mono text-[12px] text-ink-secondary tabular-nums">
                            {pass.notReturningToday
                              ? 'N/A'
                              : pass.returnTime
                                ? formatTime(pass.returnTime)
                                : '—'}
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusBadge
                              label={pass.status}
                              tone={
                                pass.status === 'APPROVED'
                                  ? 'success'
                                  : pass.status === 'REJECTED'
                                    ? 'danger'
                                    : 'accent'
                              }
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {totalPages > 1 && (
                  <div className="flex items-center justify-between border-t border-subtle px-4 py-3 text-[12px] text-ink-secondary">
                    <span className="font-mono tabular-nums">
                      Page {page + 1} / {totalPages}
                    </span>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={page === 0}
                        onClick={() => setPage((p) => Math.max(0, p - 1))}
                      >
                        Prev
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={page >= totalPages - 1}
                        onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </Card>
        </>
      )}
    </Screen>
  );
}
