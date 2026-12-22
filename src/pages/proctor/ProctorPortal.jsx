import React, { useState, useMemo } from 'react';
import {
  UserCheck,
  Users,
  Bell,
  Clock,
  LogOut,
  MapPin,
  CheckCircle2,
  Search,
  CheckCheck,
  Phone,
  Mail,
  FileSpreadsheet,
  Check,
  ArrowUpDown,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { formatDateShort, formatTime } from '../../utils/formatters';
import {
  Screen,
  Card,
  Stat,
  StatusBadge,
  Button,
  SegmentedControl,
  Modal,
} from '../../components/ui';

export default function ProctorPortal() {
  const {
    currentUser,
    activeTab,
    setActiveTab,
    students = [],
    gatePasses = [],
    proctorNotifications = [],
    markProctorNotificationRead,
    markAllProctorNotificationsRead,
    syncStudentsFromSupabase,
    addToast,
  } = useApp();

  const activeSubTab = activeTab === 'proctorees' ? 'proctorees' : 'alerts';
  const setActiveSubTab = (next) => {
    setActiveTab(next === 'proctorees' ? 'proctorees' : 'proctor');
  };

  const [alertFilter, setAlertFilter] = useState('all'); // 'all' | 'unread'
  const [studentSearch, setStudentSearch] = useState('');
  const [residenceFilter, setResidenceFilter] = useState('ALL');
  const [selectedStudentForHistory, setSelectedStudentForHistory] = useState(null);
  const [sortBy, setSortBy] = useState('name');

  const assignedStudents = useMemo(() => {
    if (!currentUser?.id && !currentUser?.staffId) return [];
    return students.filter(
      (s) =>
        s.proctorId === currentUser.id ||
        s.proctorId === currentUser.staffId ||
        s.proctorName?.toLowerCase() === currentUser.name?.toLowerCase()
    );
  }, [students, currentUser]);

  const myNotifications = useMemo(() => {
    if (!currentUser?.id && !currentUser?.staffId) return [];
    return proctorNotifications.filter(
      (n) => n.staffId === currentUser.id || n.staffId === currentUser.staffId
    );
  }, [proctorNotifications, currentUser]);

  const unreadAlertsCount = useMemo(
    () => myNotifications.filter((n) => n.status === 'unread').length,
    [myNotifications]
  );

  const filteredAlerts = useMemo(
    () => myNotifications.filter((n) => (alertFilter === 'unread' ? n.status === 'unread' : true)),
    [myNotifications, alertFilter]
  );

  const proctoreesWithStatus = useMemo(() => {
    return assignedStudents.map((stu) => {
      const studentPasses = gatePasses
        .filter((p) => p.studentId === stu.id || p.usn?.toUpperCase() === stu.usn?.toUpperCase())
        .sort((a, b) => new Date(b.requestedAt || b.date) - new Date(a.requestedAt || a.date));

      const activeExit = studentPasses.find(
        (p) => p.status === 'APPROVED' && (!p.returnVerifiedBySecurity || p.notReturningToday)
      );

      return {
        ...stu,
        isCurrentlyExited: Boolean(activeExit),
        activePass: activeExit || null,
        totalPassesCount: studentPasses.length,
        allPasses: studentPasses,
      };
    });
  }, [assignedStudents, gatePasses]);

  const currentlyExitedCount = proctoreesWithStatus.filter((s) => s.isCurrentlyExited).length;
  const onCampusCount = proctoreesWithStatus.length - currentlyExitedCount;

  const filteredProctorees = useMemo(() => {
    const list = proctoreesWithStatus.filter((s) => {
      if (residenceFilter !== 'ALL' && s.residenceType !== residenceFilter) return false;
      if (studentSearch.trim()) {
        const q = studentSearch.toLowerCase();
        const hay = `${s.name} ${s.usn} ${s.department} ${s.phone} ${s.email}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return [...list].sort((a, b) =>
      sortBy === 'usn'
        ? String(a.usn).localeCompare(String(b.usn))
        : String(a.name).localeCompare(String(b.name))
    );
  }, [proctoreesWithStatus, residenceFilter, studentSearch, sortBy]);

  return (
    <Screen className="space-y-6">
      <Card padding="md">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge label={currentUser.designation || 'Faculty Proctor'} dot={false} />
              <StatusBadge label="Live Gate Synced" tone="success" />
            </div>
            <h2 className="mt-1.5 truncate text-[17px] font-semibold text-ink-primary lg:text-[24px] lg:leading-8">
              {currentUser.name}
            </h2>
            <p className="mt-0.5 truncate text-[13px] text-ink-secondary">
              <span className="font-mono text-ink-primary tabular-nums">{currentUser.staffId}</span> ·{' '}
              {currentUser.department}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                syncStudentsFromSupabase();
                addToast('Synced', 'Fetched latest campus checkout activity.', 'success');
              }}
            >
              Refresh Data
            </Button>
            {unreadAlertsCount > 0 && (
              <Button
                variant="primary"
                size="sm"
                onClick={() =>
                  markAllProctorNotificationsRead(currentUser.id || currentUser.staffId)
                }
              >
                <CheckCheck className="h-4 w-4" strokeWidth={1.75} />
                Mark All Read
              </Button>
            )}
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Assigned Students" value={assignedStudents.length} icon={Users} tone="accent" />
        <Stat label="On Campus" value={onCampusCount} icon={CheckCircle2} tone="success" />
        <Stat label="Checked Out" value={currentlyExitedCount} icon={LogOut} tone="default" />
        <Stat
          label="Exit Alerts"
          value={myNotifications.length}
          sub={`${unreadAlertsCount} unread`}
          icon={Bell}
          tone={unreadAlertsCount > 0 ? 'danger' : 'default'}
        />
      </div>

      <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
        <SegmentedControl
          ariaLabel="Proctor views"
          value={activeSubTab}
          onChange={setActiveSubTab}
          options={[
            { value: 'alerts', label: 'Exit Alerts', count: unreadAlertsCount || undefined, icon: Bell },
            { value: 'proctorees', label: 'My Students', count: assignedStudents.length, icon: Users },
          ]}
        />

        {activeSubTab === 'alerts' && (
          <SegmentedControl
            ariaLabel="Filter alerts"
            value={alertFilter}
            onChange={setAlertFilter}
            options={[
              { value: 'all', label: `All (${myNotifications.length})` },
              { value: 'unread', label: `Unread (${unreadAlertsCount})` },
            ]}
          />
        )}
      </div>

      {activeSubTab === 'alerts' && (
        <Card className="overflow-hidden">
          {filteredAlerts.length === 0 ? (
            <div className="p-8 text-center">
              <CheckCircle2 className="mx-auto h-7 w-7 text-status-success-fg" strokeWidth={1.75} />
              <p className="mt-2.5 text-[15px] font-semibold text-ink-primary">
                No campus exit alerts
              </p>
              <p className="mt-1 text-[13px] text-ink-secondary">
                All assigned students are on campus or alerts are read.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-divider">
              {filteredAlerts.map((notif) => {
                const isUnread = notif.status === 'unread';
                return (
                  <div
                    key={notif.id}
                    className={`flex min-h-[56px] flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center ${
                      isUnread ? 'bg-raised' : ''
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[14px] font-semibold text-ink-primary">
                          {notif.studentName}
                        </span>
                        <span className="select-text font-mono text-[12px] text-ink-secondary tabular-nums">
                          {notif.studentUsn}
                        </span>
                        {isUnread && <StatusBadge label="New" tone="accent" />}
                        {notif.notReturningToday && (
                          <StatusBadge label="Final Exit" dot={false} />
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-secondary">
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                          <Clock className="h-3.5 w-3.5 text-accent" strokeWidth={1.75} />
                          {formatTime(notif.exitTime)} ({formatDateShort(notif.exitTime)})
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5" strokeWidth={1.75} />
                          {notif.destination || notif.reason}
                        </span>
                      </div>
                    </div>

                    {isUnread ? (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => markProctorNotificationRead(notif.id)}
                      >
                        <Check className="h-4 w-4" strokeWidth={1.75} />
                        Acknowledge
                      </Button>
                    ) : (
                      <StatusBadge label="Acknowledged" tone="success" />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {activeSubTab === 'proctorees' && (
        <Card className="overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-subtle p-4 sm:flex-row sm:items-center sm:justify-between">
            <h3 className="text-[15px] font-semibold text-ink-primary">Assigned Students</h3>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:w-60 sm:flex-initial">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-tertiary" strokeWidth={1.75} />
                <input
                  type="text"
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Search USN or name..."
                  className="min-h-[44px] lg:min-h-[36px] w-full rounded-lg border border-subtle bg-canvas pl-9 pr-3 text-[13px] text-ink-primary placeholder:text-ink-tertiary outline-none"
                />
              </div>
              <select
                value={residenceFilter}
                onChange={(e) => setResidenceFilter(e.target.value)}
                aria-label="Filter by residence"
                className="min-h-[44px] lg:min-h-[36px] rounded-lg border border-subtle bg-canvas px-3 text-[13px] text-ink-primary outline-none"
              >
                <option value="ALL" className="bg-surface">All Residences</option>
                <option value="Day Scholar" className="bg-surface">Day Scholars</option>
                <option value="Hosteller" className="bg-surface">Hostellers</option>
              </select>
            </div>
          </div>

          {filteredProctorees.length === 0 ? (
            <p className="p-8 text-center text-[13px] text-ink-secondary">
              No matching students found.
            </p>
          ) : (
            <>
              {/* Mobile 56px stacked rows */}
              <div className="divide-y divide-divider lg:hidden">
                {filteredProctorees.map((stu) => (
                  <div key={stu.id} className="min-h-[56px] space-y-2 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-[14px] font-semibold text-ink-primary">
                          {stu.name}
                        </p>
                        <p className="select-text font-mono text-[12px] text-ink-secondary tabular-nums">
                          {stu.usn} · {stu.residenceType}
                        </p>
                      </div>
                      <StatusBadge
                        label={stu.isCurrentlyExited ? 'EXITED' : 'ON CAMPUS'}
                        tone={stu.isCurrentlyExited ? 'accent' : 'success'}
                      />
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setSelectedStudentForHistory(stu)}
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" strokeWidth={1.75} />
                      History ({stu.totalPassesCount})
                    </Button>
                  </div>
                ))}
              </div>

              {/* Desktop sortable table */}
              <div className="hidden max-h-[520px] overflow-auto lg:block">
                <table className="w-full text-left text-[13px]">
                  <thead className="sticky top-0 z-10 border-b border-subtle bg-surface text-[12px] font-medium text-ink-secondary">
                    <tr>
                      <th className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => setSortBy((s) => (s === 'name' ? 'usn' : 'name'))}
                          className="inline-flex items-center gap-1 hover-text"
                        >
                          Student
                          <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      </th>
                      <th className="px-4 py-3">Department</th>
                      <th className="px-4 py-3">Contact</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">History</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-divider">
                    {filteredProctorees.map((stu) => (
                      <tr key={stu.id} className="h-[44px] hover-surface">
                        <td className="px-4 py-2.5">
                          <p className="font-medium text-ink-primary">{stu.name}</p>
                          <p className="select-text font-mono text-[12px] text-ink-secondary tabular-nums">
                            {stu.usn}
                          </p>
                        </td>
                        <td className="px-4 py-2.5 text-ink-secondary">
                          {stu.department} · {stu.residenceType}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[12px] text-ink-secondary tabular-nums">
                          {stu.phone || stu.email}
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusBadge
                            label={stu.isCurrentlyExited ? 'EXITED' : 'ON CAMPUS'}
                            tone={stu.isCurrentlyExited ? 'accent' : 'success'}
                          />
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setSelectedStudentForHistory(stu)}
                          >
                            History ({stu.totalPassesCount})
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      )}

      <Modal
        open={Boolean(selectedStudentForHistory)}
        onClose={() => setSelectedStudentForHistory(null)}
        title={
          selectedStudentForHistory
            ? `Checkout History — ${selectedStudentForHistory.name}`
            : 'History'
        }
        subtitle={
          selectedStudentForHistory
            ? `${selectedStudentForHistory.usn} · ${selectedStudentForHistory.department}`
            : ''
        }
      >
        {selectedStudentForHistory?.allPasses?.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-ink-secondary">
            No gate passes generated yet by this student.
          </p>
        ) : (
          <div className="divide-y divide-divider">
            {selectedStudentForHistory?.allPasses?.map((pass) => (
              <div key={pass.id} className="space-y-1.5 py-3 text-[13px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="select-text font-mono font-medium text-ink-primary tabular-nums">
                    {pass.id}
                  </span>
                  <StatusBadge
                    label={pass.status}
                    tone={
                      pass.status === 'RETURNED'
                        ? 'success'
                        : pass.status === 'APPROVED'
                          ? 'accent'
                          : 'neutral'
                    }
                  />
                </div>
                <p className="text-ink-secondary">
                  {pass.reason} · {pass.destination}
                </p>
                <p className="font-mono text-[12px] text-ink-tertiary tabular-nums">
                  {pass.date} · Exit: {pass.exitTime ? formatTime(pass.exitTime) : 'Pending'}
                </p>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </Screen>
  );
}
