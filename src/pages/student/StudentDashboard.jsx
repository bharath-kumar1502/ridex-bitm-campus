import React from 'react';
import {
  QrCode,
  Car,
  ArrowUpRight,
  Clock,
  ScanLine,
  Plus,
  Lock,
  CheckCircle2,
  Users,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  formatTime24To12,
  formatTime,
  formatDateShort,
  getGatePassWindowStatus,
} from '../../utils/formatters';
import {
  Screen,
  Card,
  SectionHeader,
  Stat,
  StatusBadge,
  Button,
} from '../../components/ui';

export default function StudentDashboard() {
  const {
    currentUser,
    rideRequests,
    gatePasses,
    setActiveTab,
  } = useApp();

  const myPasses = gatePasses.filter(
    (p) => p.studentId === currentUser.id || p.usn === currentUser.usn
  );
  const activePass =
    myPasses.find((p) => p.status === 'APPROVED' || p.status === 'PENDING') ||
    myPasses[0] ||
    null;

  const userGender = currentUser.gender || 'Male';

  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  const residenceLabel =
    currentUser.residenceType ||
    ((currentUser.vehicleType || 'None') === 'None' ? 'Hosteller' : 'Day Scholar');
  const branchShort = (currentUser.department || 'BITM').split(' ')[0];

  const isPassApproved = activePass?.status === 'APPROVED';
  const isPassPending = activePass?.status === 'PENDING';
  const isWardenLocked =
    isPassPending && activePass?.wardenApprovalStatus === 'PENDING_WARDEN';

  const passStatusLabel = activePass
    ? isPassApproved
      ? activePass.notReturningToday
        ? 'EXITED'
        : 'APPROVED'
      : isPassPending
        ? isWardenLocked
          ? 'WARDEN PENDING'
          : 'READY TO SCAN'
        : activePass.status
    : 'NONE';

  const passTone = isPassApproved
    ? 'success'
    : activePass?.status === 'REJECTED'
      ? 'danger'
      : isPassPending
        ? 'warning'
        : 'neutral';

  const isPassUsed =
    activePass &&
    (activePass.status === 'RETURNED' ||
      (isPassApproved && Boolean(activePass.notReturningToday)));

  const gateWindow = getGatePassWindowStatus();

  return (
    <Screen className="space-y-6">
      {/* Summary Header Card (single primary CTA on screen) */}
      <Card padding="lg">
        <div className="flex min-w-0 flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge label={currentUser.usn} mono />
              <span className="text-[13px] text-ink-secondary">
                {branchShort} · {residenceLabel}
              </span>
            </div>
            <h2 className="mt-2 truncate text-[20px] font-semibold leading-7 text-ink-primary lg:text-[24px] lg:leading-8">
              {greeting}, {currentUser.name.split(' ')[0]}
            </h2>
            <p className="mt-1 truncate text-[14px] text-ink-secondary">
              {currentUser.proctorName
                ? `Proctor: ${currentUser.proctorName}`
                : 'BITM Campus Access & Mobility'}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:flex sm:shrink-0 sm:items-center">
            <Button variant="primary" onClick={() => setActiveTab('checkout')}>
              <Plus className="h-4 w-4" strokeWidth={1.75} />
              Request Gate Pass
            </Button>
            <Button variant="secondary" onClick={() => setActiveTab('rides')}>
              <Car className="h-4 w-4" strokeWidth={1.75} />
              Ride Pool
            </Button>
          </div>
        </div>
      </Card>

      {/* Stat Cards: single 16px tertiary icon, 24px/600 value, 13px secondary label */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Gate Pass"
          value={activePass ? passStatusLabel : 'NONE'}
          sub={activePass ? activePass.destination : 'No active pass'}
          icon={QrCode}
          onClick={() => setActiveTab('checkout')}
        />
        <Stat
          label="Total Passes"
          value={myPasses.length}
          sub="Campus gate log"
          icon={CheckCircle2}
          onClick={() => setActiveTab('checkout')}
        />
        <Stat
          label="Ride Pool"
          value="FREE"
          sub={userGender === 'Female' ? 'Girls verified' : 'Boys verified'}
          icon={Car}
          onClick={() => setActiveTab('rides')}
        />
        <Stat
          label="Vehicle"
          value={currentUser.vehicleType && currentUser.vehicleType !== 'None' ? currentUser.vehicleType : 'Passenger'}
          sub={gateWindow.allowed ? 'Gate window open' : 'Gate window closed'}
          icon={Users}
          onClick={() => setActiveTab('rides')}
        />
      </div>

      {/* Main Content: natural content heights (items-start), plain hairline rows inside cards */}
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-12">
        {/* Ride Pool Card: strict privacy (zero nearby riders or other users' open requests exposed) */}
        <Card className="lg:col-span-8">
          <div className="p-4 lg:p-6">
            <SectionHeader
              title={`Ride Pool · ${userGender === 'Female' ? 'Girls Only' : 'Boys Only'}`}
              subtitle="Free Rapido-style peer bike & car pooling across Ballari"
              badge={<StatusBadge label="Verified only" tone="success" />}
              action={
                <Button variant="secondary" size="sm" onClick={() => setActiveTab('rides')}>
                  Open Pool
                  <ArrowUpRight className="h-4 w-4" strokeWidth={1.75} />
                </Button>
              }
            />

            <div className="mt-5 flex flex-col items-start justify-between gap-3 border-t border-divider pt-4 sm:flex-row sm:items-center">
              <p className="text-[14px] text-ink-secondary">
                Request a ride when heading to or from campus, or go online to accept nearby same-gender requests.
              </p>
              <Button variant="secondary" size="sm" onClick={() => setActiveTab('rides')}>
                Request or drive
              </Button>
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-divider px-4 py-3 text-[13px] text-ink-secondary lg:px-6">
            <span>Rider locations are hidden until a ride is matched.</span>
            <button
              type="button"
              onClick={() => setActiveTab('rides')}
              className="font-medium text-accent hover-text"
            >
              Open Pool →
            </button>
          </div>
        </Card>

        {/* Active Gate Pass Card: sizes to content, white QR tile with 12px padding, plain hairline rows */}
        <Card className="lg:col-span-4">
          <div className="p-4 lg:p-6">
            <SectionHeader
              title="Active Gate Pass"
              badge={activePass ? <StatusBadge label={passStatusLabel} tone={passTone} /> : null}
              action={
                <Button variant="secondary" size="sm" onClick={() => setActiveTab('checkout')}>
                  Open
                </Button>
              }
            />

            {activePass ? (
              <div className="mt-4 space-y-4">
                <div className="rounded-control border border-subtle bg-raised p-4">
                  {isWardenLocked ? (
                    <div className="flex items-start gap-3">
                      <Lock className="mt-0.5 h-4 w-4 shrink-0 text-ink-tertiary" strokeWidth={1.75} />
                      <div className="min-w-0">
                        <p className="text-[14px] font-medium text-ink-primary">
                          Awaiting Warden approval
                        </p>
                        <p className="mt-0.5 text-[12px] text-ink-secondary">
                          Hostel Warden sign-off unlocks gate QR scan.
                        </p>
                      </div>
                    </div>
                  ) : activePass.status === 'REJECTED' ||
                    activePass.wardenApprovalStatus === 'WARDEN_REJECTED' ? (
                    <p className="text-[14px] font-medium text-status-danger-fg">
                      Pass rejected
                    </p>
                  ) : isPassUsed ? (
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[14px] font-medium text-ink-primary">Pass used</p>
                        {activePass.exitTime && (
                          <p className="mt-0.5 text-[12px] text-ink-secondary">
                            Exited{' '}
                            <span className="font-mono text-ink-primary tabular-nums">
                              {formatTime(activePass.exitTime)}
                            </span>
                          </p>
                        )}
                      </div>
                      <CheckCircle2 className="h-5 w-5 shrink-0 text-status-success-fg" strokeWidth={1.75} />
                    </div>
                  ) : isPassApproved && !activePass.notReturningToday ? (
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-[14px] font-medium text-ink-primary">
                        Exited at{' '}
                        <span className="font-mono tabular-nums">
                          {formatTime(activePass.exitTime)}
                        </span>
                      </p>
                      <Button variant="primary" size="sm" onClick={() => setActiveTab('checkout')}>
                        <ScanLine className="h-4 w-4" strokeWidth={1.75} />
                        Scan gate QR
                      </Button>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-[14px] font-medium text-ink-primary">
                        Approved. Scan the gate QR to exit
                      </p>
                      <Button variant="primary" size="sm" onClick={() => setActiveTab('checkout')}>
                        <ScanLine className="h-4 w-4" strokeWidth={1.75} />
                        Scan gate QR
                      </Button>
                    </div>
                  )}
                </div>

                <dl className="divide-y divide-divider border-t border-divider text-[14px]">
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="text-[13px] text-ink-secondary">Pass ID</dt>
                    <dd className="select-text truncate font-mono text-[13px] font-medium text-ink-primary tabular-nums">
                      {activePass.id}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="text-[13px] text-ink-secondary">Destination</dt>
                    <dd className="truncate font-medium text-ink-primary">{activePass.destination}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="text-[13px] text-ink-secondary">Reason</dt>
                    <dd className="truncate text-ink-primary">{activePass.reason}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="text-[13px] text-ink-secondary">Return</dt>
                    <dd className="font-mono text-[13px] text-ink-primary tabular-nums">
                      {activePass.notReturningToday ? (
                        'FINAL EXIT'
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5 text-ink-tertiary" strokeWidth={1.75} />
                          {formatTime24To12(activePass.expectedReturnTime)}
                        </span>
                      )}
                    </dd>
                  </div>
                </dl>
              </div>
            ) : (
              <div className="mt-4 border-t border-divider pt-4">
                <p className="text-[14px] font-medium text-ink-primary">No active gate pass</p>
                <p className="mt-1 text-[13px] text-ink-secondary">
                  Request a digital pass before exiting BITM Main Gate.
                </p>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-divider px-4 py-3 text-[13px] text-ink-secondary lg:px-6">
            <span className="truncate">
              {activePass?.exitTime ? (
                <>
                  Exited{' '}
                  <span className="font-mono text-ink-primary tabular-nums">
                    {formatTime(activePass.exitTime)}
                  </span>
                </>
              ) : activePass ? (
                isWardenLocked ? 'Awaiting Warden approval' : 'Scan security gate QR to log exit'
              ) : (
                gateWindow.allowed ? 'Gate pass window open' : 'Gate window closed. Opens 09:00 AM.'
              )}
            </span>
          </div>
        </Card>
      </div>
    </Screen>
  );
}
