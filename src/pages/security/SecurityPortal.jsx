import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { QRCodeSVG } from 'qrcode.react';
import { Capacitor } from '@capacitor/core';
import { KeepAwake } from '@capacitor-community/keep-awake';
import {
  Search,
  CheckCircle2,
  MapPin,
  Phone,
  LogIn,
  LogOut,
  UserCheck,
  History,
  X,
  QrCode,
  Home,
  Mail,
  WifiOff,
  RefreshCw,
  Maximize2,
  ArrowUpDown,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { supabase } from '../../lib/supabaseClient';
import {
  GATE_QR_ROTATE_SECONDS,
  GATE_QR_MAX_AGE_SECONDS,
  GATE_QR_FETCH_AHEAD_SECONDS,
  DEFAULT_GATE_ID,
} from '../../config/gateConfig';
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
} from '../../components/ui';

function toLocalISODate(value) {
  if (!value) return '';
  const str = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return str.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getLogStatusMeta(pass) {
  if (pass.status === 'REJECTED' || pass.wardenApprovalStatus === 'WARDEN_REJECTED') {
    return { label: 'REJECTED', tone: 'danger' };
  }
  if (pass.status === 'PENDING') {
    if (
      pass.studentResidenceType === 'Hosteller' &&
      pass.wardenApprovalStatus === 'PENDING_WARDEN'
    ) {
      return { label: 'WARDEN PENDING', tone: 'neutral' };
    }
    return { label: 'READY TO SCAN', tone: 'accent' };
  }
  if (pass.status === 'APPROVED') {
    return pass.notReturningToday
      ? { label: 'FINAL EXIT', tone: 'success' }
      : { label: 'OFF CAMPUS', tone: 'success' };
  }
  if (pass.status === 'RETURNED') {
    return {
      label: pass.returnVerifiedBySecurity ? 'RETURNED' : 'RETURN PENDING',
      tone: 'accent',
    };
  }
  return { label: pass.status || 'LOGGED', tone: 'neutral' };
}

const LOG_PAGE_SIZE = 20;

export default function SecurityPortal() {
  const {
    currentUser,
    gatePasses,
    parentSmsLogs = [],
    processSecurityQrScan,
    syncStudentsFromSupabase,
    addToast,
  } = useApp();

  const [tab, setTab] = useState('awaiting'); // 'awaiting' | 'returns'
  const [logScope, setLogScope] = useState('all');
  const [logSearch, setLogSearch] = useState('');
  const [logSortDir, setLogSortDir] = useState('desc');
  const [logPage, setLogPage] = useState(0);
  const [scanInput, setScanInput] = useState('');
  const [lastScanResult, setLastScanResult] = useState(null);
  const [standeeOpen, setStandeeOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // Rotating Gate QR state (refreshes every 25s, pre-fetched 3s early, hidden after 40s stale)
  const [gateTokenState, setGateTokenState] = useState(null); // { token, gateId, issuedAt, receivedAtMs }
  const [reconnecting, setReconnecting] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const prefetchTimerRef = useRef(null);
  const retryTimerRef = useRef(null);
  const mountedRef = useRef(true);

  const today = getTodayISO();
  const badgeId = currentUser.badgeId || currentUser.usn || 'SEC-BITM-01';
  const gateCheckpoint = currentUser.gateAssigned || 'BITM Main Gate #1';

  // Keep native screen awake while Security Gate QR is displayed
  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      KeepAwake.keepAwake().catch(() => {});
    }
    return () => {
      if (Capacitor.isNativePlatform()) {
        KeepAwake.allowSleep().catch(() => {});
      }
    };
  }, []);

  const fetchNextGateToken = useCallback(async () => {
    if (!supabase) {
      setReconnecting(true);
      return false;
    }
    try {
      const { data, error } = await supabase.functions.invoke('gate-token', {
        body: { gateId: DEFAULT_GATE_ID },
      });
      if (!mountedRef.current) return false;
      if (error || !data?.ok || !data?.token) {
        setReconnecting(true);
        return false;
      }
      const receivedAtMs = Date.now();
      setGateTokenState({
        token: data.token,
        gateId: data.gate_id || DEFAULT_GATE_ID,
        issuedAt: data.issued_at,
        receivedAtMs,
      });
      setNowMs(receivedAtMs);
      setReconnecting(false);
      return true;
    } catch {
      if (mountedRef.current) setReconnecting(true);
      return false;
    }
  }, []);

  // Pre-fetch next token 3s before 25s rotation so QR never flashes blank
  useEffect(() => {
    mountedRef.current = true;

    const scheduleCycle = async () => {
      const ok = await fetchNextGateToken();
      if (!mountedRef.current) return;
      clearTimeout(prefetchTimerRef.current);
      clearTimeout(retryTimerRef.current);

      if (ok) {
        const delayMs = Math.max(
          1000,
          (GATE_QR_ROTATE_SECONDS - GATE_QR_FETCH_AHEAD_SECONDS) * 1000
        );
        prefetchTimerRef.current = setTimeout(scheduleCycle, delayMs);
      } else {
        retryTimerRef.current = setTimeout(scheduleCycle, 3000);
      }
    };

    scheduleCycle();

    const onOnline = () => {
      clearTimeout(retryTimerRef.current);
      scheduleCycle();
    };
    const onOffline = () => {
      setReconnecting(true);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const tickInterval = setInterval(() => {
      setNowMs(Date.now());
    }, 250);

    return () => {
      mountedRef.current = false;
      clearTimeout(prefetchTimerRef.current);
      clearTimeout(retryTimerRef.current);
      clearInterval(tickInterval);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [fetchNextGateToken]);

  const tokenElapsedSec = gateTokenState
    ? Math.max(0, (nowMs - gateTokenState.receivedAtMs) / 1000)
    : GATE_QR_MAX_AGE_SECONDS + 1;
  const isTokenStale = !gateTokenState || tokenElapsedSec >= GATE_QR_MAX_AGE_SECONDS;
  const remainingRotateSec = gateTokenState
    ? Math.max(0, Math.ceil(GATE_QR_ROTATE_SECONDS - tokenElapsedSec))
    : 0;
  const rotateProgress = gateTokenState
    ? Math.max(0, Math.min(1, 1 - tokenElapsedSec / GATE_QR_ROTATE_SECONDS))
    : 0;
  const ringCircumference = 2 * Math.PI * 18;
  const ringDashOffset = ringCircumference * (1 - rotateProgress);

  useEffect(() => {
    if (!syncStudentsFromSupabase) return undefined;
    const interval = setInterval(() => {
      syncStudentsFromSupabase();
    }, 10000);
    return () => clearInterval(interval);
  }, [syncStudentsFromSupabase]);

  const handleManualRefresh = async () => {
    if (syncing) return;
    setSyncing(true);
    await Promise.all([syncStudentsFromSupabase?.(), fetchNextGateToken()]);
    setSyncing(false);
    addToast('Gate Feed Synced', 'Latest gate token and scans loaded.', 'info');
  };

  const smsLogByPassId = useMemo(() => {
    const map = new Map();
    parentSmsLogs.forEach((log) => {
      if (log?.gatePassId && !map.has(log.gatePassId)) map.set(log.gatePassId, log);
    });
    return map;
  }, [parentSmsLogs]);

  const awaitingScanPasses = useMemo(
    () =>
      gatePasses.filter(
        (p) =>
          p.status === 'PENDING' &&
          (p.wardenApprovalStatus === 'NOT_REQUIRED' ||
            p.wardenApprovalStatus === 'WARDEN_APPROVED' ||
            !p.wardenApprovalStatus)
      ),
    [gatePasses]
  );

  const expectedReturnPasses = useMemo(
    () =>
      gatePasses.filter(
        (p) =>
          !p.notReturningToday &&
          (p.status === 'APPROVED' ||
            (p.status === 'RETURNED' && !p.returnVerifiedBySecurity))
      ),
    [gatePasses]
  );

  const todayPasses = useMemo(
    () =>
      gatePasses.filter(
        (p) =>
          toLocalISODate(p.date) === today ||
          toLocalISODate(p.exitTime) === today ||
          toLocalISODate(p.returnTime) === today ||
          toLocalISODate(p.requestedAt) === today
      ),
    [gatePasses, today]
  );

  const sortedLogs = useMemo(() => {
    const source = logScope === 'today' ? todayPasses : gatePasses;
    const q = logSearch.trim().toLowerCase();
    return [...source]
      .filter((pass) => {
        if (!q) return true;
        const hay = `${pass.id || ''} ${pass.studentName || ''} ${pass.usn || ''} ${pass.reason || ''} ${pass.destination || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => {
        const ta = new Date(a.returnTime || a.exitTime || a.requestedAt || a.date || 0).getTime();
        const tb = new Date(b.returnTime || b.exitTime || b.requestedAt || b.date || 0).getTime();
        return logSortDir === 'asc' ? ta - tb : tb - ta;
      });
  }, [gatePasses, todayPasses, logScope, logSearch, logSortDir]);

  const totalLogPages = Math.max(1, Math.ceil(sortedLogs.length / LOG_PAGE_SIZE));
  const pagedLogs = sortedLogs.slice(
    logPage * LOG_PAGE_SIZE,
    logPage * LOG_PAGE_SIZE + LOG_PAGE_SIZE
  );

  const offCampusReturningCount = gatePasses.filter(
    (p) => p.status === 'APPROVED' && !p.notReturningToday
  ).length;
  const clearedExitsToday = todayPasses.filter(
    (p) => p.status === 'APPROVED' || p.status === 'RETURNED'
  ).length;
  const verifiedReturnsToday = todayPasses.filter(
    (p) => p.status === 'RETURNED' && p.returnVerifiedBySecurity
  ).length;

  const handleManualOverride = async (rawCode) => {
    try {
      const result = await processSecurityQrScan(rawCode);
      setLastScanResult(result);
      if (result?.ok) setScanInput('');
    } catch (err) {
      setLastScanResult({
        ok: false,
        message: `Error updating pass: ${err?.message || err}`,
      });
    }
  };

  return (
    <Screen className="space-y-6">
      {/* Header Bar */}
      <Card padding="md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-[17px] font-semibold text-ink-primary lg:text-[24px] lg:leading-8">
              {currentUser.name}
            </h2>
            <p className="mt-0.5 truncate text-[13px] text-ink-secondary">
              <span className="font-mono text-ink-primary tabular-nums">{badgeId}</span> ·{' '}
              {gateCheckpoint} · {currentUser.shift || 'On Duty'}
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={handleManualRefresh}>
            <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} strokeWidth={1.75} />
            Sync Feed
          </Button>
        </div>
      </Card>

      {/* Live Rotating Security Gate QR (25s refresh, pre-fetched at 22s, stopped at 40s if offline) */}
      <Card padding="lg">
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-divider pb-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-[17px] font-semibold text-ink-primary">Live Gate QR</h3>
                {reconnecting && (
                  <StatusBadge label="Reconnecting" tone="warning" />
                )}
              </div>
              <p className="mt-0.5 text-[13px] text-ink-secondary">
                Refreshes every{' '}
                <span className="font-mono text-ink-primary tabular-nums">
                  {GATE_QR_ROTATE_SECONDS}s
                </span>{' '}
                · Students scan this code at the gate
              </p>
            </div>

            <div className="flex items-center gap-3">
              <div className="relative flex h-11 w-11 items-center justify-center">
                <svg className="h-11 w-11 -rotate-90" viewBox="0 0 44 44" aria-hidden="true">
                  <circle
                    cx="22"
                    cy="22"
                    r="18"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                    className="text-divider"
                  />
                  <circle
                    cx="22"
                    cy="22"
                    r="18"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringDashOffset}
                    className={reconnecting ? 'text-status-warning-fg' : 'text-accent'}
                  />
                </svg>
                <span className="absolute font-mono text-[11px] font-semibold text-ink-primary tabular-nums">
                  {isTokenStale ? '--' : `${remainingRotateSec}s`}
                </span>
              </div>

              <Button
                variant="primary"
                size="sm"
                disabled={isTokenStale}
                onClick={() => setStandeeOpen(true)}
              >
                <Maximize2 className="h-4 w-4" strokeWidth={1.75} />
                Full QR
              </Button>
            </div>
          </div>

          <div className="flex w-full flex-col items-center justify-center">
            {isTokenStale ? (
              <div className="flex w-full max-w-[320px] aspect-square flex-col items-center justify-center rounded-xl bg-raised p-6 text-center">
                <WifiOff className="h-8 w-8 text-status-warning-fg" strokeWidth={1.75} />
                <p className="mt-3 text-[15px] font-semibold text-ink-primary">Reconnecting</p>
                <p className="mt-1 text-[13px] text-ink-secondary">
                  Stale gate code hidden for security. Restoring live QR...
                </p>
                <Button variant="secondary" size="sm" className="mt-4" onClick={fetchNextGateToken}>
                  <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Retry
                </Button>
              </div>
            ) : (
              <div className="w-full max-w-[320px] rounded-xl bg-qr-bg p-4">
                <QRCodeSVG
                  value={gateTokenState.token}
                  size={288}
                  level="M"
                  includeMargin={false}
                  fgColor="#101828"
                  bgColor="#FFFFFF"
                  className="h-auto w-full"
                />
              </div>
            )}
          </div>

          <div className="border-t border-divider pt-4">
            <div className="rounded-lg bg-raised p-4">
              <p className="mb-2 text-[12px] font-medium text-ink-secondary">
                Manual Pass Lookup / Gate Override
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (scanInput.trim()) handleManualOverride(scanInput);
                }}
                className="flex flex-col gap-2 sm:flex-row"
              >
                <div className="relative flex-1">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-tertiary"
                    strokeWidth={1.75}
                  />
                  <input
                    type="text"
                    value={scanInput}
                    onChange={(e) => setScanInput(e.target.value)}
                    placeholder="Pass ID (RIDEX-PASS-...) or USN"
                    className="min-h-[44px] lg:min-h-[40px] w-full rounded-lg border border-subtle bg-surface pl-9 pr-3 font-mono text-[13px] text-ink-primary placeholder:font-sans placeholder:text-ink-tertiary outline-none"
                  />
                </div>
                <Button type="submit" variant="primary">
                  Approve / Verify
                </Button>
              </form>
            </div>

            {lastScanResult && (
              <div
                className={`flex items-start justify-between gap-3 rounded-lg border p-3.5 text-[13px] ${
                  !lastScanResult.ok
                    ? 'border-subtle bg-status-danger-tint text-status-danger-fg'
                    : 'border-subtle bg-status-success-tint text-ink-primary'
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <p className="font-semibold">{lastScanResult.message}</p>
                  {lastScanResult.pass && (
                    <p className="text-[12px] text-ink-secondary">
                      {lastScanResult.pass.studentName} (
                      <span className="font-mono">{lastScanResult.pass.usn}</span>) ·{' '}
                      {lastScanResult.pass.destination}
                    </p>
                  )}
                  {lastScanResult.parentEmailLog && (
                    <p className="flex items-center gap-1.5 text-[12px] text-status-success-fg">
                      <Mail className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Parent Email: <span className="font-mono">{lastScanResult.parentEmail}</span>
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  aria-label="Dismiss result"
                  onClick={() => setLastScanResult(null)}
                  className="p-1 text-ink-secondary hover-text"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
            )}
          </div>
        </div>
      </Card>

      {/* KPI Strip: 2-up on base, 4-up on lg */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Ready to Exit" value={awaitingScanPasses.length} icon={QrCode} tone="accent" />
        <Stat label="Exits Today" value={clearedExitsToday} icon={LogOut} tone="success" />
        <Stat label="Expected Returns" value={offCampusReturningCount} icon={LogIn} tone="default" />
        <Stat label="Returns Today" value={verifiedReturnsToday} icon={UserCheck} tone="success" />
      </div>

      <SegmentedControl
        ariaLabel="Gate queues"
        value={tab}
        onChange={setTab}
        fullWidth
        className="lg:w-auto"
        options={[
          { value: 'awaiting', label: 'Awaiting Scan', count: awaitingScanPasses.length, icon: QrCode },
          { value: 'returns', label: 'Returns', count: expectedReturnPasses.length, icon: LogIn },
        ]}
      />

      {tab === 'awaiting' && (
        <Card className="overflow-hidden">
          {awaitingScanPasses.length === 0 ? (
            <p className="p-8 text-center text-[13px] text-ink-secondary">
              No students pending at gate right now.
            </p>
          ) : (
            <div className="divide-y divide-divider">
              {awaitingScanPasses.map((pass) => (
                <div
                  key={pass.id}
                  className="flex min-h-[56px] flex-col justify-between gap-3 p-4 lg:flex-row lg:items-center"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[14px] font-semibold text-ink-primary">
                        {pass.studentName}
                      </span>
                      <span className="select-text font-mono text-[12px] text-ink-secondary tabular-nums">
                        {pass.usn}
                      </span>
                      <StatusBadge label={pass.id} mono dot={false} />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-secondary">
                      <span>{pass.reason}</span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-accent" strokeWidth={1.75} />
                        {pass.destination}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <Phone className="h-3 w-3" strokeWidth={1.75} />
                        {pass.phone}
                      </span>
                    </div>
                  </div>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => handleManualOverride(pass.id)}
                  >
                    <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />
                    Approve Exit
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === 'returns' && (
        <Card className="overflow-hidden">
          {expectedReturnPasses.length === 0 ? (
            <p className="p-8 text-center text-[13px] text-ink-secondary">
              No returning students pending right now.
            </p>
          ) : (
            <div className="divide-y divide-divider">
              {expectedReturnPasses.map((pass) => (
                <div
                  key={pass.id}
                  className="flex min-h-[56px] flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[12px] text-ink-primary tabular-nums">
                        {pass.id}
                      </span>
                      <StatusBadge
                        label={`DUE ${formatTime24To12(pass.expectedReturnTime)}`}
                        mono
                        tone="accent"
                      />
                    </div>
                    <p className="mt-1 text-[13px] font-medium text-ink-primary">
                      {pass.studentName} ({pass.usn})
                    </p>
                    <p className="text-[12px] text-ink-secondary">
                      Exited {formatTime(pass.exitTime)} · {pass.destination}
                    </p>
                  </div>
                  <Button variant="secondary" size="sm" onClick={() => handleManualOverride(pass.id)}>
                    <CheckCircle2 className="h-4 w-4 text-accent" strokeWidth={1.75} />
                    Verify Return
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Gate Logs: 56px stacked mobile rows on base/md; sticky sortable paginated table on lg */}
      <Card id="security-gate-logs" className="overflow-hidden">
        <div className="flex flex-col justify-between gap-3 border-b border-subtle p-4 sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="flex items-center gap-2 text-[15px] font-semibold text-ink-primary">
              <History className="h-4 w-4 text-ink-secondary" strokeWidth={1.75} />
              Gate Logs
            </h3>
            <SegmentedControl
              ariaLabel="Gate logs scope"
              value={logScope}
              onChange={(val) => {
                setLogScope(val);
                setLogPage(0);
              }}
              options={[
                { value: 'all', label: `All (${gatePasses.length})` },
                { value: 'today', label: `Today (${todayPasses.length})` },
              ]}
            />
          </div>

          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-tertiary"
              strokeWidth={1.75}
            />
            <input
              type="text"
              value={logSearch}
              onChange={(e) => {
                setLogSearch(e.target.value);
                setLogPage(0);
              }}
              placeholder="Search USN, name, pass ID..."
              className="min-h-[44px] lg:min-h-[36px] w-full rounded-lg border border-subtle bg-canvas pl-9 pr-3 text-[13px] text-ink-primary placeholder:text-ink-tertiary outline-none"
            />
          </div>
        </div>

        {pagedLogs.length === 0 ? (
          <p className="p-8 text-center text-[13px] text-ink-secondary">
            No gate logs matching current filter.
          </p>
        ) : (
          <>
            {/* Mobile / Tablet 56px rows */}
            <div className="divide-y divide-divider lg:hidden">
              {pagedLogs.map((pass) => {
                const statusMeta = getLogStatusMeta(pass);
                return (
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
                      <StatusBadge label={statusMeta.label} tone={statusMeta.tone} />
                    </div>
                    <p className="text-[12px] text-ink-secondary">
                      {pass.reason} · {pass.destination}
                    </p>
                    <p className="font-mono text-[12px] text-ink-tertiary tabular-nums">
                      Exit: {formatTime(pass.exitTime)} · Return:{' '}
                      {pass.notReturningToday ? 'FINAL' : formatTime(pass.returnTime)}
                    </p>
                  </div>
                );
              })}
            </div>

            {/* Desktop sticky header sortable table */}
            <div className="hidden max-h-[480px] overflow-auto lg:block">
              <table className="w-full text-left text-[13px]">
                <thead className="sticky top-0 z-10 border-b border-subtle bg-surface text-[12px] font-medium text-ink-secondary">
                  <tr>
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => setLogSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                        className="inline-flex items-center gap-1 hover-text"
                      >
                        Pass ID / Date
                        <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </button>
                    </th>
                    <th className="px-4 py-3">Student / USN</th>
                    <th className="px-4 py-3">Reason &amp; Destination</th>
                    <th className="px-4 py-3">Exit</th>
                    <th className="px-4 py-3">Return</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-divider">
                  {pagedLogs.map((pass) => {
                    const statusMeta = getLogStatusMeta(pass);
                    return (
                      <tr key={pass.id} className="h-[44px] hover-surface">
                        <td className="whitespace-nowrap px-4 py-2.5">
                          <p className="select-text font-mono font-medium text-ink-primary tabular-nums">
                            {pass.id}
                          </p>
                          <p className="font-mono text-[12px] text-ink-tertiary tabular-nums">
                            {formatDateShort(pass.date || pass.requestedAt)}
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
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[12px] text-ink-secondary tabular-nums">
                          {formatTime(pass.exitTime)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[12px] text-ink-secondary tabular-nums">
                          {pass.notReturningToday ? (
                            <span className="inline-flex items-center gap-1">
                              <Home className="h-3 w-3" strokeWidth={1.75} />
                              FINAL
                            </span>
                          ) : (
                            formatTime(pass.returnTime)
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5">
                          <StatusBadge label={statusMeta.label} tone={statusMeta.tone} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {totalLogPages > 1 && (
              <div className="flex items-center justify-between border-t border-subtle px-4 py-3 text-[12px] text-ink-secondary">
                <span className="font-mono tabular-nums">
                  Page {logPage + 1} / {totalLogPages}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={logPage === 0}
                    onClick={() => setLogPage((p) => Math.max(0, p - 1))}
                  >
                    Prev
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={logPage >= totalLogPages - 1}
                    onClick={() => setLogPage((p) => Math.min(totalLogPages - 1, p + 1))}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      {/* Fullscreen Live Rotating QR Modal */}
      {standeeOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            onClick={() => setStandeeOpen(false)}
            className="fixed inset-0 z-[9999] flex flex-col items-center justify-center gap-4 bg-canvas p-4 pt-safe pb-safe"
          >
            <button
              type="button"
              onClick={() => setStandeeOpen(false)}
              aria-label="Close fullscreen QR"
              className="fixed right-4 top-[calc(1rem+env(safe-area-inset-top))] flex h-11 w-11 items-center justify-center rounded-lg border border-subtle bg-surface text-ink-primary"
            >
              <X className="h-5 w-5" strokeWidth={1.75} />
            </button>
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex flex-col items-center gap-4"
            >
              {isTokenStale ? (
                <div className="flex h-72 w-72 flex-col items-center justify-center rounded-xl bg-raised p-6 text-center">
                  <WifiOff className="h-8 w-8 text-status-warning-fg" strokeWidth={1.75} />
                  <p className="mt-3 text-[15px] font-semibold text-ink-primary">Reconnecting</p>
                </div>
              ) : (
                <div className="rounded-xl bg-qr-bg p-4">
                  <QRCodeSVG
                    value={gateTokenState.token}
                    size={280}
                    level="M"
                    includeMargin={false}
                    fgColor="#101828"
                    bgColor="#FFFFFF"
                  />
                </div>
              )}
              <div className="flex items-center gap-2 font-mono text-[13px] text-ink-secondary tabular-nums">
                {reconnecting
                  ? 'Reconnecting...'
                  : `Refreshes in ${remainingRotateSec}s`}
              </div>
            </div>
          </div>,
          document.body
        )}
    </Screen>
  );
}
