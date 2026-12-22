import React, { useState, useMemo } from 'react';
import {
  CheckCircle2,
  XCircle,
  Clock,
  MapPin,
  Phone,
  ShieldCheck,
  History,
  UserCheck,
  QrCode,
  ArrowUpDown,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  formatDateShort,
  formatTime,
  formatTime24To12,
  getInitials,
  getTodayISO,
} from '../../utils/formatters';
import {
  Screen,
  Card,
  Stat,
  StatusBadge,
  Button,
  SegmentedControl,
  Modal,
  Field,
} from '../../components/ui';

export default function WardenPortal() {
  const { currentUser, gatePasses, wardenApprovePass, wardenRejectPass } = useApp();

  const [tab, setTab] = useState('pending'); // 'pending' | 'approved' | 'history'
  const [sortDir, setSortDir] = useState('desc');
  const [rejectModalPass, setRejectModalPass] = useState(null);
  const [rejectReason, setRejectReason] = useState(
    'Parent confirmation required before leaving hostel.'
  );

  const today = getTodayISO();
  const scopeGender = currentUser.genderScope || 'Male';

  const hostelPasses = useMemo(
    () =>
      gatePasses.filter(
        (p) => p.studentResidenceType === 'Hosteller' && p.studentGender === scopeGender
      ),
    [gatePasses, scopeGender]
  );

  const sortedHistory = useMemo(() => {
    const copy = [...hostelPasses];
    copy.sort((a, b) => {
      const ta = new Date(a.requestedAt || a.date || 0).getTime();
      const tb = new Date(b.requestedAt || b.date || 0).getTime();
      return sortDir === 'asc' ? ta - tb : tb - ta;
    });
    return copy;
  }, [hostelPasses, sortDir]);

  const pendingWardenPasses = useMemo(
    () => hostelPasses.filter((p) => p.wardenApprovalStatus === 'PENDING_WARDEN'),
    [hostelPasses]
  );

  const approvedPasses = useMemo(
    () =>
      hostelPasses.filter(
        (p) => p.wardenApprovalStatus === 'WARDEN_APPROVED' && p.status !== 'RETURNED'
      ),
    [hostelPasses]
  );

  const todayApprovedCount = hostelPasses.filter(
    (p) => p.date === today && p.wardenApprovalStatus === 'WARDEN_APPROVED'
  ).length;

  const currentlyOutCount = hostelPasses.filter(
    (p) => p.status === 'APPROVED' && !p.notReturningToday
  ).length;

  const rejectedTodayCount = hostelPasses.filter(
    (p) => p.date === today && p.wardenApprovalStatus === 'WARDEN_REJECTED'
  ).length;

  const handleConfirmReject = async (e) => {
    e.preventDefault();
    if (!rejectModalPass) return;
    await wardenRejectPass(
      rejectModalPass.id,
      rejectReason.trim() || 'Declined by Hostel Warden'
    );
    setRejectModalPass(null);
  };

  return (
    <Screen className="space-y-6">
      <Card padding="md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-[17px] font-semibold text-ink-primary lg:text-[24px] lg:leading-8">
              {currentUser.name}
            </h2>
            <p className="mt-0.5 truncate text-[13px] text-ink-secondary">
              <span className="font-mono text-ink-primary tabular-nums">
                {currentUser.wardenId || currentUser.usn}
              </span>{' '}
              · {currentUser.hostelAssigned} ·{' '}
              {scopeGender === 'Female' ? 'Girls Hostel' : 'Boys Hostel'}
            </p>
          </div>
          <StatusBadge label="Approval Unlocks Gate Scan" tone="success" />
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Pending Approval"
          value={pendingWardenPasses.length}
          sub="Awaiting sign-off"
          icon={Clock}
          tone="accent"
        />
        <Stat
          label="Approved Today"
          value={todayApprovedCount}
          sub="Gate QR unlocked"
          icon={CheckCircle2}
          tone="success"
        />
        <Stat
          label="Outside"
          value={currentlyOutCount}
          sub="Scanned out"
          icon={UserCheck}
          tone="default"
        />
        <Stat
          label="Rejected Today"
          value={rejectedTodayCount}
          sub="Declined"
          icon={XCircle}
          tone="danger"
        />
      </div>

      <SegmentedControl
        ariaLabel="Warden sections"
        value={tab}
        onChange={setTab}
        fullWidth
        className="lg:w-auto"
        options={[
          { value: 'pending', label: 'Pending', count: pendingWardenPasses.length, icon: Clock },
          { value: 'approved', label: 'Approved', count: approvedPasses.length, icon: QrCode },
          { value: 'history', label: 'Logs', count: hostelPasses.length, icon: History },
        ]}
      />

      {tab === 'pending' && (
        <Card className="overflow-hidden">
          {pendingWardenPasses.length === 0 ? (
            <div className="p-8 text-center">
              <ShieldCheck className="mx-auto h-7 w-7 text-status-success-fg" strokeWidth={1.75} />
              <p className="mt-2.5 text-[15px] font-semibold text-ink-primary">
                No pending hostel requests
              </p>
              <p className="mt-1 text-[13px] text-ink-secondary">
                Outpass requests from {currentUser.hostelAssigned} residents appear here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-divider">
              {pendingWardenPasses.map((pass) => (
                <div
                  key={pass.id}
                  className="flex min-h-[56px] flex-col justify-between gap-3 p-4 lg:flex-row lg:items-center"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-subtle bg-raised font-mono text-[11px] font-semibold text-ink-primary">
                        {getInitials(pass.studentName)}
                      </span>
                      <span className="text-[14px] font-semibold text-ink-primary">
                        {pass.studentName}
                      </span>
                      <span className="select-text font-mono text-[12px] text-ink-secondary tabular-nums">
                        {pass.usn}
                      </span>
                      <StatusBadge label={pass.id} mono dot={false} />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-secondary">
                      <span className="font-medium text-ink-primary">{pass.reason}</span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-accent" strokeWidth={1.75} />
                        {pass.destination}
                      </span>
                      <span className="font-mono tabular-nums">
                        {pass.notReturningToday
                          ? 'FINAL EXIT'
                          : `RET ${formatTime24To12(pass.expectedReturnTime)}`}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <Phone className="h-3 w-3" strokeWidth={1.75} />
                        {pass.phone}
                      </span>
                    </div>
                    {pass.notes && (
                      <p className="text-[12px] text-ink-secondary">{pass.notes}</p>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <Button variant="primary" size="sm" onClick={() => wardenApprovePass(pass.id)}>
                      <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />
                      Approve &amp; Unlock
                    </Button>
                    <Button variant="danger" size="sm" onClick={() => setRejectModalPass(pass)}>
                      <XCircle className="h-4 w-4" strokeWidth={1.75} />
                      Reject
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === 'approved' && (
        <Card className="overflow-hidden">
          {approvedPasses.length === 0 ? (
            <div className="p-8 text-center">
              <QrCode className="mx-auto h-7 w-7 text-ink-secondary" strokeWidth={1.75} />
              <p className="mt-2.5 text-[15px] font-semibold text-ink-primary">
                No active approved hosteller passes
              </p>
              <p className="mt-1 text-[13px] text-ink-secondary">
                Approved passes stay tracked until the student returns.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-divider">
              {approvedPasses.map((pass) => (
                <div
                  key={pass.id}
                  className="flex min-h-[56px] flex-col justify-between gap-2 p-4 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="select-text font-mono text-[12px] font-medium text-ink-primary tabular-nums">
                        {pass.id}
                      </span>
                      <StatusBadge
                        label={
                          pass.status === 'APPROVED'
                            ? pass.notReturningToday
                              ? 'EXITED FINAL'
                              : 'SCANNED OUT'
                            : 'QR UNLOCKED'
                        }
                        tone={pass.status === 'APPROVED' ? 'success' : 'accent'}
                      />
                    </div>
                    <p className="mt-1 text-[13px] font-medium text-ink-primary">
                      {pass.studentName}{' '}
                      <span className="select-text font-mono text-ink-secondary tabular-nums">
                        ({pass.usn})
                      </span>
                    </p>
                    <p className="text-[12px] text-ink-secondary">
                      {pass.reason} · {pass.destination}
                    </p>
                  </div>
                  <div className="font-mono text-[12px] text-ink-secondary tabular-nums sm:text-right">
                    <p>
                      {pass.notReturningToday
                        ? 'FINAL EXIT'
                        : `DUE ${formatTime24To12(pass.expectedReturnTime)}`}
                    </p>
                    <p className="text-ink-tertiary">
                      {pass.exitTime ? `EXITED ${formatTime(pass.exitTime)}` : 'AWAITING SCAN'}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === 'history' && (
        <Card className="overflow-hidden">
          {/* Base stacked rows */}
          <div className="divide-y divide-divider lg:hidden">
            {sortedHistory.length === 0 ? (
              <p className="p-8 text-center text-[13px] text-ink-secondary">
                No hostel outpass records found.
              </p>
            ) : (
              sortedHistory.map((pass) => (
                <div key={pass.id} className="min-h-[56px] space-y-1 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="select-text font-mono text-[12px] font-medium text-ink-primary tabular-nums">
                      {pass.id}
                    </span>
                    <StatusBadge
                      label={pass.wardenApprovalStatus.replace('_', ' ')}
                      tone={
                        pass.wardenApprovalStatus === 'WARDEN_APPROVED'
                          ? 'success'
                          : pass.wardenApprovalStatus === 'WARDEN_REJECTED'
                            ? 'danger'
                            : 'neutral'
                      }
                    />
                  </div>
                  <p className="text-[13px] font-medium text-ink-primary">
                    {pass.studentName}{' '}
                    <span className="font-mono text-[12px] text-ink-secondary">{pass.usn}</span>
                  </p>
                  <p className="text-[12px] text-ink-secondary">
                    {pass.reason} · {pass.destination}
                  </p>
                </div>
              ))
            )}
          </div>

          {/* Desktop sticky table */}
          <div className="hidden max-h-[520px] overflow-auto lg:block">
            <table className="w-full text-left text-[13px]">
              <thead className="sticky top-0 z-10 border-b border-subtle bg-surface text-[12px] font-medium text-ink-secondary">
                <tr>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                      className="inline-flex items-center gap-1 hover-text"
                    >
                      Pass ID / Date
                      <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </th>
                  <th className="px-4 py-3">Student &amp; USN</th>
                  <th className="px-4 py-3">Reason &amp; Destination</th>
                  <th className="px-4 py-3">Warden Decision</th>
                  <th className="px-4 py-3">Gate Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-divider">
                {sortedHistory.map((pass) => (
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
                    <td className="px-4 py-2.5">
                      <StatusBadge
                        label={pass.wardenApprovalStatus.replace('_', ' ')}
                        tone={
                          pass.wardenApprovalStatus === 'WARDEN_APPROVED'
                            ? 'success'
                            : pass.wardenApprovalStatus === 'WARDEN_REJECTED'
                              ? 'danger'
                              : 'neutral'
                        }
                      />
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[12px] text-ink-secondary tabular-nums">
                      {pass.status === 'RETURNED'
                        ? `RETURNED ${formatTime(pass.returnTime)}`
                        : pass.exitTime
                          ? `EXITED ${formatTime(pass.exitTime)}`
                          : pass.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={Boolean(rejectModalPass)}
        onClose={() => setRejectModalPass(null)}
        title={rejectModalPass ? `Reject Pass ${rejectModalPass.id}` : 'Reject Pass'}
        subtitle={
          rejectModalPass
            ? `${rejectModalPass.studentName} (${rejectModalPass.usn}) · ${rejectModalPass.destination}`
            : ''
        }
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setRejectModalPass(null)}>
              Cancel
            </Button>
            <Button type="submit" form="warden-reject-form" variant="danger">
              Confirm Rejection
            </Button>
          </div>
        }
      >
        <form id="warden-reject-form" onSubmit={handleConfirmReject} className="space-y-3">
          <Field label="Reason for Rejection" htmlFor="warden-reject-reason">
            <textarea
              id="warden-reject-reason"
              rows={3}
              required
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-subtle bg-canvas p-3 text-[15px] text-ink-primary outline-none"
            />
          </Field>
        </form>
      </Modal>
    </Screen>
  );
}
