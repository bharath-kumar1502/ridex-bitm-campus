import React, { useState, useEffect, Suspense, lazy } from 'react';
import {
  QrCode,
  ScanLine,
  ShieldCheck,
  Plus,
  History,
  Home,
  Lock,
  CheckCircle2,
  Mail,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
const QrScannerModal = lazy(() => import('../../components/QrScannerModal'));
import { CHECKOUT_REASONS } from '../../data/seedData';
import {
  formatDateShort,
  formatTime,
  formatTime24To12,
  formatDateTime,
  getGatePassWindowStatus,
} from '../../utils/formatters';
import {
  Screen,
  Card,
  StatusBadge,
  Button,
  Chip,
  Field,
  Modal,
} from '../../components/ui';

export default function DigitalCheckoutPage() {
  const {
    currentUser,
    gatePasses,
    createGatePass,
    processStudentGateQrScan,
    addToast,
  } = useApp();

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [selectedPassId, setSelectedPassId] = useState(null);
  const [windowStatus, setWindowStatus] = useState(() => getGatePassWindowStatus());
  const [scannerOpen, setScannerOpen] = useState(false);
  const [lastScanResult, setLastScanResult] = useState(null);

  const [form, setForm] = useState({
    reason: 'Lunch/Market',
    destination: '',
    expectedReturnTime: '15:30',
    notReturningToday: false,
    notes: '',
  });

  useEffect(() => {
    const timer = setInterval(() => {
      setWindowStatus(getGatePassWindowStatus());
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  const isHosteller =
    currentUser.residenceType === 'Hosteller' || (currentUser.vehicleType || 'None') === 'None';
  const canGeneratePass = isHosteller || windowStatus.allowed;

  const myPasses = gatePasses.filter(
    (p) => p.studentId === currentUser.id || p.usn === currentUser.usn
  );

  const currentPass =
    myPasses.find((p) => p.id === selectedPassId) ||
    myPasses.find((p) => p.status === 'APPROVED' || p.status === 'PENDING') ||
    myPasses[0] ||
    null;

  const handleCreatePass = async (e) => {
    e.preventDefault();
    if (!canGeneratePass) {
      addToast(windowStatus.title, windowStatus.message, 'warning');
      return;
    }
    if (!form.destination.trim()) return;
    if (!form.notReturningToday && !form.expectedReturnTime) return;

    const created = await createGatePass({
      ...form,
      gateCheckpoint: isHosteller ? 'BITM Hostel Gate #2' : 'BITM Main Gate #1',
    });
    if (!created) return;

    setSelectedPassId(created.id);
    setShowCreateForm(false);
    setForm({
      reason: 'Lunch/Market',
      destination: '',
      expectedReturnTime: isHosteller ? '20:00' : '15:30',
      notReturningToday: false,
      notes: '',
    });
  };

  const handleGateQrScan = async (rawQr) => {
    try {
      const result = await processStudentGateQrScan(rawQr, currentPass?.id || null);
      setLastScanResult(result);
      if (result?.ok && result.pass?.id) {
        setSelectedPassId(result.pass.id);
      }
      return result;
    } catch (err) {
      const errRes = {
        ok: false,
        message: err?.message || 'Gate code expired, scan again',
      };
      setLastScanResult(errRes);
      return errRes;
    }
  };

  const getStatusMeta = (pass) => {
    const status = pass?.status;
    const wardenStatus = pass?.wardenApprovalStatus;

    if (status === 'PENDING' && wardenStatus === 'PENDING_WARDEN') {
      return { label: 'WARDEN PENDING', tone: 'warning' };
    }
    if (status === 'APPROVED') {
      return {
        label: pass?.notReturningToday ? 'FINAL EXIT' : 'APPROVED',
        tone: 'success',
      };
    }
    if (status === 'PENDING') {
      return {
        label: wardenStatus === 'WARDEN_APPROVED' ? 'WARDEN APPROVED' : 'APPROVED',
        tone: 'info',
      };
    }
    if (status === 'RETURNED') {
      return { label: 'RETURNED', tone: 'info' };
    }
    if (status === 'REJECTED' || wardenStatus === 'WARDEN_REJECTED') {
      return { label: 'REJECTED', tone: 'danger' };
    }
    return { label: status || 'LOGGED', tone: 'neutral' };
  };

  const isLockedByWarden =
    currentPass &&
    currentPass.studentResidenceType === 'Hosteller' &&
    currentPass.status === 'PENDING' &&
    currentPass.wardenApprovalStatus !== 'WARDEN_APPROVED';

  const isPassRejected =
    currentPass &&
    (currentPass.status === 'REJECTED' || currentPass.wardenApprovalStatus === 'WARDEN_REJECTED');

  const isPassUsed =
    currentPass &&
    (currentPass.status === 'RETURNED' ||
      (currentPass.status === 'APPROVED' && Boolean(currentPass.notReturningToday)));

  const isExitedReturnExpected =
    currentPass && currentPass.status === 'APPROVED' && !currentPass.notReturningToday;

  const isApprovedForExitScan =
    currentPass && currentPass.status === 'PENDING' && !isLockedByWarden && !isPassRejected;

  const currentMeta = currentPass ? getStatusMeta(currentPass) : null;

  const disabledReasonText = !canGeneratePass ? 'Gate window closed. Opens 09:00 AM.' : '';

  return (
    <Screen className="space-y-6">
      <Card padding="md">
        <div className="flex min-w-0 flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="min-w-0">
            <h2 className="text-[20px] font-semibold leading-7 text-ink-primary lg:text-[24px] lg:leading-8">
              Campus Digital Gate Pass
            </h2>
            <p className="mt-0.5 text-[14px] text-ink-secondary">
              {isHosteller
                ? 'Hosteller pass (24/7). Warden sign-off unlocks gate QR scan.'
                : 'Day scholar gate hours: 09:00 AM - 04:00 PM.'}
            </p>
          </div>
          <div className="flex flex-col items-stretch gap-1.5 sm:items-end">
            <Button
              variant="primary"
              disabled={!canGeneratePass}
              onClick={() => setShowCreateForm(true)}
            >
              <Plus className="h-4 w-4" strokeWidth={1.75} />
              {isHosteller ? 'Request Hostel Pass' : 'Create Gate Pass'}
            </Button>
            {disabledReasonText && (
              <p className="text-[12px] text-ink-secondary sm:text-right">{disabledReasonText}</p>
            )}
          </div>
        </div>
      </Card>

      {lastScanResult && (
        <Card
          padding="md"
          bordered={false}
          className={
            lastScanResult.ok
              ? 'bg-status-success-tint text-status-success-fg'
              : 'bg-status-danger-tint text-status-danger-fg'
          }
        >
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="min-w-0 space-y-1">
              <p className="text-[14px] font-semibold text-ink-primary">
                {lastScanResult.message}
              </p>
              {(lastScanResult.parentEmailLog || lastScanResult.parentSms) && (() => {
                const emailStatus =
                  lastScanResult.emailAlertStatus ||
                  lastScanResult.parentEmailLog?.status ||
                  'SENT';
                const targetEmail =
                  lastScanResult.parentEmail ||
                  lastScanResult.parentEmailLog?.recipientEmail ||
                  lastScanResult.parentSms?.recipientPhone;
                const isFailed = emailStatus === 'FAILED';
                const isSim = emailStatus === 'SIMULATED';
                return (
                  <p
                    className={`flex items-center gap-1.5 text-[13px] ${
                      isFailed ? 'text-status-danger-fg' : 'text-status-success-fg'
                    }`}
                  >
                    <Mail className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    <span>
                      {isFailed
                        ? 'Parent email failed for '
                        : isSim
                          ? 'Parent email simulated for '
                          : 'Parent email sent to '}
                      <span className="select-text font-mono">{targetEmail}</span>
                      {isFailed && lastScanResult.emailError
                        ? ` (${lastScanResult.emailError})`
                        : ''}
                    </span>
                  </p>
                );
              })()}
            </div>
            <Button variant="secondary" size="sm" onClick={() => setLastScanResult(null)}>
              Dismiss
            </Button>
          </div>
        </Card>
      )}

      <div className="grid min-w-0 items-start gap-6 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-7">
          {currentPass ? (
            <Card className="mx-auto w-full max-w-[420px] lg:max-w-none">
              <div className="flex items-center justify-between gap-2 border-b border-divider px-4 py-3.5 lg:px-6">
                <div className="min-w-0">
                  <p className="text-[12px] text-ink-tertiary">Pass ID</p>
                  <p className="select-text truncate font-mono text-[13px] font-semibold text-ink-primary tabular-nums">
                    {currentPass.id}
                  </p>
                </div>
                <StatusBadge label={currentMeta.label} tone={currentMeta.tone} />
              </div>

              <div className="space-y-5 p-4 lg:p-6">
                {/* Status-driven Gate Action Card (no student QR rendered) */}
                {isLockedByWarden ? (
                  <div className="flex items-start gap-3 rounded-control bg-raised p-4">
                    <Lock className="mt-0.5 h-5 w-5 shrink-0 text-ink-tertiary" strokeWidth={1.75} />
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold text-ink-primary">
                        Locked until Warden approves
                      </p>
                      <p className="mt-0.5 text-[13px] text-ink-secondary">
                        Hostel Warden approval unlocks gate QR scan.
                      </p>
                    </div>
                  </div>
                ) : isPassRejected ? (
                  <div className="rounded-control bg-status-danger-tint p-4">
                    <p className="text-[14px] font-semibold text-status-danger-fg">
                      Pass rejected
                    </p>
                  </div>
                ) : isPassUsed ? (
                  <div className="flex items-center justify-between gap-3 rounded-control bg-raised p-4">
                    <div className="min-w-0">
                      <p className="text-[15px] font-semibold text-ink-primary">Pass used</p>
                      {currentPass.exitTime && (
                        <p className="mt-1 text-[13px] text-ink-secondary">
                          Exited at{' '}
                          <span className="font-mono text-ink-primary tabular-nums">
                            {formatTime(currentPass.exitTime)}
                          </span>
                        </p>
                      )}
                    </div>
                    <CheckCircle2 className="h-6 w-6 shrink-0 text-status-success-fg" strokeWidth={1.75} />
                  </div>
                ) : isExitedReturnExpected ? (
                  <div className="flex flex-col gap-3 rounded-control bg-raised p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-[15px] font-semibold text-ink-primary">
                        Exited at{' '}
                        <span className="font-mono tabular-nums">
                          {formatTime(currentPass.exitTime)}
                        </span>
                      </p>
                      <p className="mt-0.5 text-[13px] text-ink-secondary">
                        Scan the security gate QR on return to campus.
                      </p>
                    </div>
                    <Button
                      variant="primary"
                      size="cta"
                      onClick={() => setScannerOpen(true)}
                    >
                      <ScanLine className="h-4 w-4" strokeWidth={1.75} />
                      Scan gate QR
                    </Button>
                  </div>
                ) : isApprovedForExitScan ? (
                  <div className="flex flex-col gap-3 rounded-control bg-raised p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-[15px] font-semibold text-ink-primary">
                        Approved. Scan the gate QR to exit
                      </p>
                      <p className="mt-0.5 text-[13px] text-ink-secondary">
                        Point your camera at the rotating QR displayed at BITM Security Gate.
                      </p>
                    </div>
                    <Button
                      variant="primary"
                      size="cta"
                      onClick={() => setScannerOpen(true)}
                    >
                      <ScanLine className="h-4 w-4" strokeWidth={1.75} />
                      Scan gate QR
                    </Button>
                  </div>
                ) : null}

                {/* Clean hairline definition list (no nested boxes) */}
                <div className="min-w-0 space-y-4">
                  <div>
                    <h3 className="truncate text-[17px] font-semibold text-ink-primary">
                      {currentPass.studentName}
                    </h3>
                    <p className="mt-0.5 text-[13px] text-ink-secondary">
                      <span className="select-text font-mono text-ink-primary tabular-nums">
                        {currentPass.usn}
                      </span>{' '}
                      · {currentPass.department}
                    </p>
                  </div>

                  <dl className="divide-y divide-divider border-t border-divider text-[14px]">
                    <div className="flex items-center justify-between gap-3 py-2.5">
                      <dt className="text-[13px] text-ink-secondary">Reason</dt>
                      <dd className="font-medium text-ink-primary">{currentPass.reason}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-3 py-2.5">
                      <dt className="text-[13px] text-ink-secondary">Destination</dt>
                      <dd className="truncate font-medium text-ink-primary">
                        {currentPass.destination}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3 py-2.5">
                      <dt className="text-[13px] text-ink-secondary">Checkpoint</dt>
                      <dd className="font-mono text-[13px] text-ink-primary">
                        {currentPass.gateCheckpoint || 'BITM Main Gate #1'}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3 py-2.5">
                      <dt className="text-[13px] text-ink-secondary">Expected Return</dt>
                      <dd className="font-mono text-[13px] text-ink-primary tabular-nums">
                        {currentPass.notReturningToday
                          ? 'FINAL EXIT'
                          : formatTime24To12(currentPass.expectedReturnTime)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3 py-2.5">
                      <dt className="text-[13px] text-ink-secondary">Requested</dt>
                      <dd className="font-mono text-[12px] text-ink-primary tabular-nums">
                        {formatDateTime(currentPass.requestedAt)}
                      </dd>
                    </div>
                    {currentPass.exitTime && (
                      <div className="flex items-center justify-between gap-3 py-2.5">
                        <dt className="text-[13px] text-ink-secondary">Exit Logged</dt>
                        <dd className="font-mono text-[13px] text-status-success-fg tabular-nums">
                          {formatTime(currentPass.exitTime)}
                        </dd>
                      </div>
                    )}
                    {!currentPass.notReturningToday && currentPass.returnTime && (
                      <div className="flex items-center justify-between gap-3 py-2.5">
                        <dt className="text-[13px] text-ink-secondary">Return Logged</dt>
                        <dd className="font-mono text-[13px] text-accent tabular-nums">
                          {formatTime(currentPass.returnTime)}{' '}
                          {currentPass.returnVerifiedBySecurity ? '(Verified)' : ''}
                        </dd>
                      </div>
                    )}
                  </dl>

                  {currentPass.rejectionReason && (
                    <p className="rounded-badge bg-status-danger-tint px-3 py-2 text-[13px] text-status-danger-fg">
                      Note: {currentPass.rejectionReason}
                    </p>
                  )}

                  {currentPass.status === 'RETURNED' && (
                    <div className="flex items-center gap-2 text-[13px] text-status-success-fg">
                      <ShieldCheck className="h-4 w-4" strokeWidth={1.75} />
                      <span>
                        {currentPass.returnVerifiedBySecurity
                          ? 'Return verified by Gate Security'
                          : 'Return logged, awaiting guard sign-off'}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </Card>
          ) : (
            <Card padding="lg" className="mx-auto max-w-[420px] text-center lg:max-w-none">
              <QrCode className="mx-auto h-7 w-7 text-ink-tertiary" strokeWidth={1.75} />
              <h3 className="mt-3 text-[15px] font-semibold text-ink-primary">
                {!isHosteller && windowStatus.phase === 'AFTER_HOURS'
                  ? 'No Exit Pass Required After 4:00 PM'
                  : 'No Digital Gate Pass Yet'}
              </h3>
              <p className="mt-1 text-[14px] text-ink-secondary">
                {!isHosteller && windowStatus.phase === 'AFTER_HOURS'
                  ? 'Day scholars can leave campus directly outside gate pass hours.'
                  : 'Request a digital pass before exiting BITM Main Gate.'}
              </p>
            </Card>
          )}
        </div>

        {/* History List (plain rows, hairline divider) */}
        <Card className="overflow-hidden lg:col-span-5">
          <div className="flex items-center justify-between border-b border-divider px-4 py-3.5">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-ink-tertiary" strokeWidth={1.75} />
              <h3 className="text-[15px] font-semibold text-ink-primary">Checkout History</h3>
            </div>
            <span className="font-mono text-[12px] text-ink-secondary tabular-nums">
              {myPasses.length}
            </span>
          </div>

          {myPasses.length === 0 ? (
            <p className="px-4 py-8 text-center text-[14px] text-ink-secondary">
              No checkout passes recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-divider">
              {myPasses.map((pass) => {
                const meta = getStatusMeta(pass);
                const isSelected = currentPass?.id === pass.id;
                return (
                  <button
                    key={pass.id}
                    type="button"
                    onClick={() => setSelectedPassId(pass.id)}
                    className={`flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors duration-100 ${
                      isSelected ? 'bg-raised' : 'hover-surface active:bg-raised'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="select-text font-mono text-[12px] font-medium text-ink-primary tabular-nums">
                          {pass.id}
                        </span>
                        <span className="font-mono text-[12px] text-ink-tertiary tabular-nums">
                          {formatDateShort(pass.date)}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[14px] font-medium text-ink-primary">
                        {pass.destination}
                      </p>
                      <p className="mt-0.5 truncate text-[13px] text-ink-secondary">
                        {pass.reason} ·{' '}
                        <span className="font-mono tabular-nums">
                          {pass.notReturningToday
                            ? 'FINAL'
                            : formatTime24To12(pass.expectedReturnTime)}
                        </span>
                      </p>
                    </div>
                    <StatusBadge label={meta.label} tone={meta.tone} />
                  </button>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      <Modal
        open={showCreateForm && canGeneratePass}
        onClose={() => setShowCreateForm(false)}
        title="Request Digital Gate Pass"
        subtitle={
          isHosteller
            ? 'Requires Hostel Warden sign-off before gate QR scan'
            : 'Scan the rotating BITM Security Gate QR on exit'
        }
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setShowCreateForm(false)}>
              Cancel
            </Button>
            <Button type="submit" form="ridex-create-pass-form" variant="primary">
              <QrCode className="h-4 w-4" strokeWidth={1.75} />
              {form.notReturningToday ? 'Submit Final Exit' : 'Submit Gate Pass'}
            </Button>
          </div>
        }
      >
        <form id="ridex-create-pass-form" onSubmit={handleCreatePass} className="space-y-4">
          <Field label="Reason for checkout">
            <div className="flex flex-wrap gap-2">
              {CHECKOUT_REASONS.map((r) => (
                <Chip
                  key={r.id}
                  selected={form.reason === r.id}
                  onClick={() =>
                    setForm({
                      ...form,
                      reason: r.id,
                      notReturningToday: r.id === 'Home' ? true : form.notReturningToday,
                    })
                  }
                >
                  {r.label}
                </Chip>
              ))}
            </div>
          </Field>

          <div className="flex items-center justify-between gap-3 rounded-control bg-raised p-3">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-[14px] font-medium text-ink-primary">
                <Home className="h-4 w-4 shrink-0 text-accent" strokeWidth={1.75} />
                Final exit (not returning today)
              </p>
              <p className="mt-0.5 text-[12px] text-ink-secondary">
                No return time required when leaving for the rest of the day.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={form.notReturningToday}
              aria-label="Not returning today"
              onClick={() =>
                setForm((prev) => ({ ...prev, notReturningToday: !prev.notReturningToday }))
              }
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-100 ${
                form.notReturningToday ? 'bg-accent' : 'border border-subtle bg-surface'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-accent-fg transition-transform duration-100 ${
                  form.notReturningToday ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <Field label="Destination" htmlFor="pass-destination">
            <input
              id="pass-destination"
              type="text"
              required
              value={form.destination}
              onChange={(e) => setForm({ ...form, destination: e.target.value })}
              placeholder="Enter destination address or locality"
              className="min-h-[44px] lg:min-h-[40px] w-full rounded-control border border-subtle bg-canvas px-3 text-[16px] lg:text-[14px] text-ink-primary placeholder:text-ink-tertiary outline-none"
            />
          </Field>

          {!form.notReturningToday && (
            <Field
              label={isHosteller ? 'Expected return time' : 'Expected return (by 16:00)'}
              htmlFor="pass-return-time"
            >
              <input
                id="pass-return-time"
                type="time"
                required
                min={isHosteller ? undefined : '09:00'}
                max={isHosteller ? undefined : '16:00'}
                value={form.expectedReturnTime}
                onChange={(e) => setForm({ ...form, expectedReturnTime: e.target.value })}
                className="min-h-[44px] lg:min-h-[40px] w-full rounded-control border border-subtle bg-canvas px-3 font-mono text-[13px] text-ink-primary outline-none"
              />
            </Field>
          )}

          <Field label="Notes (optional)" htmlFor="pass-notes">
            <input
              id="pass-notes"
              type="text"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Optional note for gate security"
              className="min-h-[44px] lg:min-h-[40px] w-full rounded-control border border-subtle bg-canvas px-3 text-[14px] text-ink-primary placeholder:text-ink-tertiary outline-none"
            />
          </Field>
        </form>
      </Modal>

      {scannerOpen && (
        <Suspense fallback={null}>
          <QrScannerModal
            isOpen={scannerOpen}
            onClose={() => setScannerOpen(false)}
            onVerifyScan={handleGateQrScan}
            title="Scan Gate QR"
            subtitle="Point camera at the live QR displayed at BITM Security Gate"
          />
        </Suspense>
      )}
    </Screen>
  );
}
