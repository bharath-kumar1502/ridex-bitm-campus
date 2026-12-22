import React, { useState, useMemo, useEffect } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Eye,
  EyeOff,
  Pencil,
  Mail,
  Phone,
  LogOut,
  RotateCcw,
  Sun,
  Moon,
  Monitor,
  RefreshCw,
  Bell,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useTheme } from '../../context/ThemeContext';
import { getInitials } from '../../utils/formatters';
import { getCurrentVersionInfo, requestManualUpdateCheck } from '../../lib/updater';
import { getRidePushStatus, requestRidePushAlerts } from '../../lib/ridePush';
import {
  Screen,
  Card,
  SectionHeader,
  StatusBadge,
  Button,
  IconButton,
  Field,
  SegmentedControl,
} from '../../components/ui';

const ROLE_BADGE_MAP = {
  student: 'Verified Student',
  proctor: 'Faculty Proctor',
  warden: 'Hostel Warden',
  security: 'Campus Security',
  admin: 'Administration',
};

function evaluatePasswordStrength(pwd) {
  const val = String(pwd || '');
  if (!val) return { score: 0, label: '' };
  let score = 0;
  if (val.length >= 4) score += 1;
  if (val.length >= 8) score += 1;
  if (/[A-Z]/.test(val) && /[a-z]/.test(val)) score += 1;
  if (/[0-9]/.test(val) && /[^A-Za-z0-9]/.test(val)) score += 1;

  if (score <= 1) return { score: 1, label: 'Weak' };
  if (score === 2) return { score: 2, label: 'Fair' };
  if (score === 3) return { score: 3, label: 'Good' };
  return { score: 4, label: 'Strong' };
}

export default function ProfilePage() {
  const {
    currentUser,
    activeRole,
    changePassword,
    updateGuardianContact,
    syncStudentsFromSupabase,
    logout,
    addToast,
  } = useApp();
  const { preference, resolvedTheme, setPreference } = useTheme();
  const isStudent = activeRole === 'student';

  const [syncing, setSyncing] = useState(false);
  const [editingGuardian, setEditingGuardian] = useState(false);
  const [guardianForm, setGuardianForm] = useState({
    parentEmail: currentUser.parentEmail || '',
    parentPhone: currentUser.parentPhone || '',
  });
  const [guardianError, setGuardianError] = useState('');
  const [savingGuardian, setSavingGuardian] = useState(false);

  const [pwdOpen, setPwdOpen] = useState(false);
  const [pwdForm, setPwdForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [showPwd, setShowPwd] = useState({
    current: false,
    next: false,
    confirm: false,
  });
  const [pwdError, setPwdError] = useState('');
  const [pwdSuccess, setPwdSuccess] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);

  const [versionInfo, setVersionInfo] = useState({
    isNative: false,
    webVersion: typeof APP_VERSION !== 'undefined' ? APP_VERSION : '1.0.0',
    buildNumber: 0,
  });
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateNote, setUpdateNote] = useState('');
  const [pushStatus, setPushStatus] = useState({ permission: 'web', firebaseReady: false });
  const [enablingPush, setEnablingPush] = useState(false);
  const [pushMessage, setPushMessage] = useState('');

  useEffect(() => {
    getRidePushStatus()
      .then(setPushStatus)
      .catch(() => {});
  }, []);

  const handleEnablePushAlerts = async () => {
    setEnablingPush(true);
    setPushMessage('');
    try {
      const res = await requestRidePushAlerts();
      if (res?.message) setPushMessage(res.message);
      const next = await getRidePushStatus();
      setPushStatus(next);
    } catch {
      setPushMessage('Live updates remain active in-app.');
    } finally {
      setEnablingPush(false);
    }
  };

  useEffect(() => {
    let active = true;
    getCurrentVersionInfo().then((info) => {
      if (active) setVersionInfo(info);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleCheckForUpdates = async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    setUpdateNote('');
    const res = await requestManualUpdateCheck();
    setCheckingUpdate(false);
    if (res?.status === 'web-skipped') {
      setUpdateNote('OTA updates run in the Android app.');
    } else if (res?.status === 'up-to-date') {
      setUpdateNote(`Up to date (v${res.current?.webVersion || versionInfo.webVersion})`);
    } else if (res?.status === 'offline') {
      setUpdateNote('Offline — connect to Wi-Fi or mobile data.');
    } else if (res?.status === 'error') {
      setUpdateNote(res.error || 'Unable to reach update server.');
    }
  };

  const strength = useMemo(
    () => evaluatePasswordStrength(pwdForm.newPassword),
    [pwdForm.newPassword]
  );

  const residenceLabel =
    currentUser.residenceType ||
    ((currentUser.vehicleType || 'None') === 'None' ? 'Hosteller' : 'Day Scholar');

  const assignmentDetail =
    activeRole === 'warden'
      ? currentUser.hostelAssigned || 'BITM Hostel'
      : activeRole === 'security'
        ? `${currentUser.gateAssigned || 'BITM Main Gate #1'}${currentUser.shift ? ` · ${currentUser.shift}` : ''}`
        : activeRole === 'proctor'
          ? `${currentUser.designation || 'Faculty Proctor'}${currentUser.cabin ? ` · ${currentUser.cabin}` : ''}`
          : currentUser.designation || currentUser.department || 'BITM Administration';

  const specRows = isStudent
    ? [
        { label: 'Full Name', value: currentUser.name || '—' },
        { label: 'USN', value: currentUser.usn || '—', mono: true },
        { label: 'Department', value: currentUser.department || '—' },
        { label: 'College Email', value: currentUser.email || '—', mono: true },
        { label: 'Student Mobile', value: currentUser.phone || '—', mono: true },
        {
          label: 'Residence & Pool',
          value: `${residenceLabel} · ${currentUser.gender === 'Female' ? 'Girls Only' : 'Boys Only'}`,
        },
        {
          label: 'Vehicle Registration',
          value:
            (currentUser.vehicleType || 'None') === 'None'
              ? 'None'
              : `${currentUser.vehicleType}${currentUser.vehicleModel ? ` - ${currentUser.vehicleModel}` : ''}`,
          mono: (currentUser.vehicleType || 'None') !== 'None',
        },
        { label: 'Assigned Proctor', value: currentUser.proctorName || 'Assigned by Admin' },
      ]
    : [
        { label: 'Full Name', value: currentUser.name || '—' },
        { label: 'Official ID / Badge', value: currentUser.usn || '—', mono: true },
        { label: 'Department', value: currentUser.department || 'BITM Ballari' },
        { label: 'Official Email', value: currentUser.email || '—', mono: true },
        { label: 'Phone Number', value: currentUser.phone || 'Not listed', mono: true },
        { label: 'Assignment', value: assignmentDetail },
      ];

  const handleSync = async () => {
    if (syncing) return;
    setSyncing(true);
    await syncStudentsFromSupabase(activeRole, currentUser);
    setSyncing(false);
    addToast('Synced', 'Live campus records refreshed.', 'success');
  };

  const openGuardianEditor = () => {
    setGuardianForm({
      parentEmail: currentUser.parentEmail || '',
      parentPhone: currentUser.parentPhone || '',
    });
    setGuardianError('');
    setEditingGuardian(true);
  };

  const handleSaveGuardian = async (e) => {
    e.preventDefault();
    setGuardianError('');
    setSavingGuardian(true);
    const res = await updateGuardianContact(guardianForm);
    setSavingGuardian(false);
    if (!res?.ok) {
      setGuardianError(res?.error || 'Unable to save alert contact.');
      return;
    }
    setEditingGuardian(false);
  };

  const handleTogglePassword = () => {
    setPwdError('');
    setPwdSuccess('');
    setPwdForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    setPwdOpen((v) => !v);
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPwdError('');
    setPwdSuccess('');

    if (pwdForm.newPassword.trim().length < 4) {
      setPwdError('New password must be at least 4 characters.');
      return;
    }
    if (pwdForm.newPassword !== pwdForm.confirmPassword) {
      setPwdError('New password and confirmation do not match.');
      return;
    }

    setSavingPwd(true);
    const res = await changePassword({
      currentPassword: pwdForm.currentPassword,
      newPassword: pwdForm.newPassword,
    });
    setSavingPwd(false);

    if (!res?.ok) {
      setPwdError(res?.error || 'Could not update password.');
      return;
    }

    setPwdForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    setPwdSuccess('Password updated and synced.');
    setTimeout(() => setPwdOpen(false), 1100);
  };

  const inputClass =
    'min-h-[44px] lg:min-h-[40px] w-full rounded-control border border-subtle bg-canvas px-3 text-[14px] text-ink-primary placeholder:text-ink-tertiary outline-none';

  return (
    <Screen className="space-y-6">
      {/* Identity Header */}
      <Card padding="lg">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="flex min-w-0 items-center gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-card bg-raised font-mono text-[15px] font-semibold text-ink-primary">
              {getInitials(currentUser.name)}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-[20px] font-semibold leading-7 text-ink-primary lg:text-[24px] lg:leading-8">
                  {currentUser.name}
                </h2>
                <StatusBadge
                  label={ROLE_BADGE_MAP[activeRole] || 'BITM Account'}
                  tone="success"
                />
              </div>
              <p className="mt-1 truncate text-[13px] text-ink-secondary">
                <span className="select-text font-mono text-ink-primary tabular-nums">
                  {currentUser.usn}
                </span>{' '}
                · <span className="select-text font-mono">{currentUser.email}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={handleSync}>
              <RotateCcw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} strokeWidth={1.75} />
              Refresh Cloud Data
            </Button>
            <Button variant="danger" size="sm" onClick={logout}>
              <LogOut className="h-4 w-4" strokeWidth={1.75} />
              Sign Out
            </Button>
          </div>
        </div>
      </Card>

      {/* Theme Appearance Setting */}
      <Card padding="md">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center lg:px-2">
          <div>
            <h3 className="text-[15px] font-semibold text-ink-primary">Appearance</h3>
            <p className="text-[13px] text-ink-secondary">
              Theme preference ({resolvedTheme} active)
            </p>
          </div>
          <SegmentedControl
            ariaLabel="Theme appearance"
            value={preference}
            onChange={setPreference}
            options={[
              { value: 'system', label: 'System', icon: Monitor },
              { value: 'dark', label: 'Dark', icon: Moon },
              { value: 'light', label: 'Light', icon: Sun },
            ]}
          />
        </div>
      </Card>

      {/* Specifications (plain hairline dividers inside single card) */}
      <Card>
        <div className="border-b border-divider px-4 py-3.5 lg:px-6">
          <SectionHeader
            title={isStudent ? 'Academic & Mobility Record' : 'Account Specifications'}
            subtitle="Institutional record managed by BITM Administration"
            badge={<StatusBadge label="Verified" icon={CheckCircle2} tone="success" />}
          />
        </div>

        <dl className="divide-y divide-divider">
          {specRows.map((item) => (
            <div
              key={item.label}
              className="grid gap-1 px-4 py-3 lg:grid-cols-12 lg:items-center lg:gap-4 lg:px-6"
            >
              <dt className="text-[13px] font-medium text-ink-secondary lg:col-span-4">
                {item.label}
              </dt>
              <dd
                className={`truncate text-[14px] text-ink-primary lg:col-span-8 ${
                  item.mono ? 'select-text font-mono tabular-nums' : 'font-medium'
                }`}
              >
                {item.value}
              </dd>
            </div>
          ))}

          {isStudent && (
            <div className="px-4 py-4 lg:grid lg:grid-cols-12 lg:items-start lg:gap-4 lg:px-6">
              <dt className="text-[13px] font-medium text-ink-secondary lg:col-span-4 lg:pt-1">
                Guardian Exit Alerts
              </dt>
              <dd className="mt-2 min-w-0 lg:col-span-8 lg:mt-0">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1.5">
                    <p className="flex items-center gap-2 text-[14px] text-ink-primary">
                      <Mail className="h-4 w-4 shrink-0 text-ink-tertiary" strokeWidth={1.75} />
                      <span className="select-text truncate font-mono text-[13px]">
                        {currentUser.parentEmail || 'Not configured'}
                      </span>
                    </p>
                    <p className="flex items-center gap-2 text-[14px] text-ink-primary">
                      <Phone className="h-4 w-4 shrink-0 text-ink-tertiary" strokeWidth={1.75} />
                      <span className="select-text font-mono text-[13px] tabular-nums">
                        {currentUser.parentPhone ? `+91 ${currentUser.parentPhone}` : 'Not registered'}
                      </span>
                    </p>
                  </div>

                  {!editingGuardian && (
                    <Button variant="secondary" size="sm" onClick={openGuardianEditor}>
                      <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Edit
                    </Button>
                  )}
                </div>

                {editingGuardian && (
                  <form
                    onSubmit={handleSaveGuardian}
                    className="mt-4 space-y-3 border-t border-divider pt-4"
                  >
                    {guardianError && (
                      <p className="rounded-badge bg-status-danger-tint px-3 py-2 text-[13px] font-medium text-status-danger-fg">
                        {guardianError}
                      </p>
                    )}
                    <Field label="Parent Email (Exit Alerts)" htmlFor="guardian-email">
                      <input
                        id="guardian-email"
                        type="email"
                        value={guardianForm.parentEmail}
                        onChange={(e) =>
                          setGuardianForm({ ...guardianForm, parentEmail: e.target.value })
                        }
                        placeholder="parent@example.com"
                        className={`${inputClass} font-mono text-[13px]`}
                      />
                    </Field>
                    <Field label="Parent 10-Digit Phone" htmlFor="guardian-phone">
                      <input
                        id="guardian-phone"
                        type="tel"
                        value={guardianForm.parentPhone}
                        onChange={(e) =>
                          setGuardianForm({ ...guardianForm, parentPhone: e.target.value })
                        }
                        placeholder="9845012345"
                        className={`${inputClass} font-mono text-[13px]`}
                      />
                    </Field>
                    <div className="flex justify-end gap-2">
                      <Button variant="secondary" size="sm" onClick={() => setEditingGuardian(false)}>
                        Cancel
                      </Button>
                      <Button type="submit" variant="primary" size="sm" disabled={savingGuardian}>
                        {savingGuardian ? 'Saving...' : 'Save Contact'}
                      </Button>
                    </div>
                  </form>
                )}
              </dd>
            </div>
          )}
        </dl>
      </Card>

      {/* Account Security */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-4 lg:px-6">
          <div className="flex items-center gap-3">
            <KeyRound className="h-4 w-4 shrink-0 text-ink-tertiary" strokeWidth={1.75} />
            <div>
              <h3 className="text-[15px] font-semibold text-ink-primary">
                Password &amp; Authentication
              </h3>
              <p className="text-[13px] text-ink-secondary">Protected by BITM Campus Auth</p>
            </div>
          </div>

          <Button variant="secondary" size="sm" onClick={handleTogglePassword}>
            {pwdOpen ? 'Close' : 'Change Password'}
          </Button>
        </div>

        {pwdOpen && (
          <form
            onSubmit={handleChangePassword}
            className="space-y-4 border-t border-divider px-4 py-4 lg:px-6"
          >
            {pwdError && (
              <p className="rounded-badge bg-status-danger-tint px-3 py-2 text-[13px] font-medium text-status-danger-fg">
                {pwdError}
              </p>
            )}
            {pwdSuccess && (
              <p className="rounded-badge bg-status-success-tint px-3 py-2 text-[13px] font-medium text-status-success-fg">
                {pwdSuccess}
              </p>
            )}

            <div className="grid gap-1 lg:grid-cols-12 lg:items-center lg:gap-4">
              <label htmlFor="pwd-current" className="text-[13px] font-medium text-ink-secondary lg:col-span-4">
                Current Password
              </label>
              <div className="relative lg:col-span-8">
                <input
                  id="pwd-current"
                  type={showPwd.current ? 'text' : 'password'}
                  required
                  value={pwdForm.currentPassword}
                  onChange={(e) => setPwdForm({ ...pwdForm, currentPassword: e.target.value })}
                  placeholder="Enter current password"
                  className={`${inputClass} pr-11`}
                />
                <IconButton
                  label="Toggle current password"
                  variant="ghost"
                  onClick={() => setShowPwd((p) => ({ ...p, current: !p.current }))}
                  className="absolute right-0.5 top-1/2 -translate-y-1/2"
                >
                  {showPwd.current ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </IconButton>
              </div>
            </div>

            <div className="grid gap-1 lg:grid-cols-12 lg:items-center lg:gap-4">
              <label htmlFor="pwd-new" className="text-[13px] font-medium text-ink-secondary lg:col-span-4">
                New Password
              </label>
              <div className="relative lg:col-span-8">
                <input
                  id="pwd-new"
                  type={showPwd.next ? 'text' : 'password'}
                  required
                  value={pwdForm.newPassword}
                  onChange={(e) => setPwdForm({ ...pwdForm, newPassword: e.target.value })}
                  placeholder="Enter new password"
                  className={`${inputClass} pr-11`}
                />
                <IconButton
                  label="Toggle new password"
                  variant="ghost"
                  onClick={() => setShowPwd((p) => ({ ...p, next: !p.next }))}
                  className="absolute right-0.5 top-1/2 -translate-y-1/2"
                >
                  {showPwd.next ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </IconButton>
              </div>
            </div>

            <div className="grid gap-1 lg:grid-cols-12 lg:items-center lg:gap-4">
              <label htmlFor="pwd-confirm" className="text-[13px] font-medium text-ink-secondary lg:col-span-4">
                Confirm New Password
              </label>
              <div className="relative lg:col-span-8">
                <input
                  id="pwd-confirm"
                  type={showPwd.confirm ? 'text' : 'password'}
                  required
                  value={pwdForm.confirmPassword}
                  onChange={(e) => setPwdForm({ ...pwdForm, confirmPassword: e.target.value })}
                  placeholder="Confirm new password"
                  className={`${inputClass} pr-11`}
                />
                <IconButton
                  label="Toggle confirm password"
                  variant="ghost"
                  onClick={() => setShowPwd((p) => ({ ...p, confirm: !p.confirm }))}
                  className="absolute right-0.5 top-1/2 -translate-y-1/2"
                >
                  {showPwd.confirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </IconButton>
              </div>
            </div>

            {pwdForm.newPassword && (
              <div className="grid gap-1 lg:grid-cols-12 lg:items-center lg:gap-4">
                <span className="text-[12px] text-ink-tertiary lg:col-span-4">Strength</span>
                <div className="flex items-center gap-2 lg:col-span-8">
                  <div className="flex flex-1 gap-1">
                    {[1, 2, 3, 4].map((idx) => (
                      <span
                        key={idx}
                        className={`h-1 flex-1 rounded-full ${
                          strength.score >= idx ? 'bg-accent' : 'bg-raised'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="text-[12px] text-ink-secondary">{strength.label}</span>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" size="sm" onClick={handleTogglePassword}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={savingPwd}>
                {savingPwd ? 'Updating...' : 'Update Password'}
              </Button>
            </div>
          </form>
        )}
      </Card>

      {/* About & App Version */}
      <Card>
        <div className="border-b border-divider px-4 py-3.5 lg:px-6">
          <SectionHeader
            title="About"
            subtitle="Installed RIDEX bundle and native Android build"
          />
        </div>

        <dl className="divide-y divide-divider">
          <div className="grid gap-1 px-4 py-3 lg:grid-cols-12 lg:items-center lg:gap-4 lg:px-6">
            <dt className="text-[13px] font-medium text-ink-secondary lg:col-span-4">
              Installed Version
            </dt>
            <dd className="select-text font-mono text-[13px] text-ink-primary tabular-nums lg:col-span-8">
              Version {versionInfo.webVersion} (build {versionInfo.buildNumber})
            </dd>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 lg:px-6">
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-ink-primary">Software Updates</p>
              <p className="font-mono text-[12px] text-ink-secondary">
                {updateNote ||
                  (versionInfo.isNative
                    ? 'Over-the-air updates enabled'
                    : 'Runs natively inside Android APK')}
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleCheckForUpdates}
              disabled={checkingUpdate}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`}
                strokeWidth={1.75}
              />
              {checkingUpdate ? 'Checking...' : 'Check for updates'}
            </Button>
          </div>

          {versionInfo.isNative && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 lg:px-6">
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-ink-primary">Ride Push Alerts</p>
                <p className="text-[12px] text-ink-secondary">
                  {pushMessage ||
                    (pushStatus.permission === 'granted' && pushStatus.firebaseReady
                      ? 'Notifications enabled for incoming ride offers and arrival alerts.'
                      : 'Allow notifications for incoming ride offers, rider arrival, and trip updates.')}
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleEnablePushAlerts}
                disabled={enablingPush}
              >
                <Bell className="h-3.5 w-3.5" strokeWidth={1.75} />
                {enablingPush
                  ? 'Checking...'
                  : pushStatus.permission === 'granted' && pushStatus.firebaseReady
                    ? 'Alerts Active'
                    : 'Enable Alerts'}
              </Button>
            </div>
          )}
        </dl>
      </Card>
    </Screen>
  );
}
