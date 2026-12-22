import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sparkles,
  GraduationCap,
  ShieldCheck,
  Building2,
  Mail,
  Lock,
  User,
  UserCheck,
  Hash,
  Phone,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { DEPARTMENTS } from '../data/seedData';
import ridexLogoImg from '../assets/ridex-logo.webp';

export default function AuthPage() {
  const {
    loginWithCredentials,
    registerStudent,
    students = [],
    staff = [],
    wardens = [],
    securityPersonnel = [],
    admins = [],
  } = useApp();

  // 'entrance' (Stage 1: BITM Building Photo) -> 'gateway' (Door Zoom + Live Counters + Login Card)
  const [stage, setStage] = useState('entrance');
  const [enteredViaDoors, setEnteredViaDoors] = useState(false);

  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [loginRole, setLoginRole] = useState('student');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [regForm, setRegForm] = useState({
    name: '',
    email: '',
    password: '',
    usn: '',
    gender: 'Male',
    department: DEPARTMENTS[0],
    phone: '',
    vehicleType: 'Bike',
    vehicleModel: '',
  });
  const [error, setError] = useState('');

  useEffect(() => {
    if (stage !== 'entrance') return undefined;
    const timer = setTimeout(() => {
      setEnteredViaDoors(true);
      setStage('gateway');
    }, 800);
    return () => clearTimeout(timer);
  }, [stage]);

  const handleSkipToLogin = () => {
    setEnteredViaDoors(false);
    setStage('gateway');
  };

  const switchLoginRole = (role) => {
    setLoginRole(role);
    setError('');
  };

  const handleDemoFill = (role) => {
    setMode('login');
    setLoginRole(role);
    setError('');

    if (role === 'student') {
      const stu = students.find((s) => s.usn === '3BR24CA009') || students[0];
      setLoginEmail(stu?.email || 'arshad.khan@bitm.edu.in');
      setLoginPassword(stu?.password || 'bitm@123');
    } else if (role === 'security') {
      const guard = securityPersonnel[0];
      setLoginEmail(guard?.email || 'ramesh.gate@bitm.edu.in');
      setLoginPassword(guard?.password || 'sec@123');
    } else if (role === 'admin') {
      const adm = admins[0];
      setLoginEmail(adm?.email || 'admin@bitm.edu.in');
      setLoginPassword(adm?.password || 'admin@123');
    } else if (role === 'proctor') {
      const proc = staff[0];
      setLoginEmail(proc?.email || 'meena.desai@bitm.edu.in');
      setLoginPassword(proc?.password || 'proctor@123');
    } else if (role === 'warden') {
      const wrd = wardens[0];
      setLoginEmail(wrd?.email || 'warden.boys@bitm.edu.in');
      setLoginPassword(wrd?.password || 'warden@123');
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    if (!loginEmail.trim() || !loginPassword.trim()) {
      setError('Please enter both your College Email / ID and password.');
      return;
    }
    setError('');
    setSubmitting(true);
    const result = await loginWithCredentials({
      email: loginEmail,
      password: loginPassword,
      role: loginRole,
    });
    setSubmitting(false);
    if (result && !result.ok) {
      setError(result.error);
    }
  };

  const handleRegister = (e) => {
    e.preventDefault();
    if (
      !regForm.name.trim() ||
      !regForm.email.trim() ||
      !regForm.usn.trim() ||
      !regForm.password.trim()
    ) {
      setError('Please fill in your full name, USN, college email, and password.');
      return;
    }
    if (regForm.password.trim().length < 4) {
      setError('Password should be at least 4 characters.');
      return;
    }
    setError('');
    registerStudent(regForm);
  };

  const darkInputClass =
    'min-h-[44px] w-full rounded-md border border-subtle bg-canvas py-2.5 pl-9 pr-3 text-base sm:text-sm text-ink-primary placeholder:text-ink-tertiary outline-none transition focus:border-accent';

  const darkRegInputClass =
    'min-h-[44px] w-full rounded-md border border-subtle bg-canvas px-3 py-2.5 text-base sm:text-sm text-ink-primary placeholder:text-ink-tertiary outline-none transition focus:border-accent';

  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-canvas text-ink-primary">
      {/* Subtle Top Controls (Entrance Screen Only) */}
      {stage === 'entrance' && (
        <header className="pointer-events-none fixed inset-x-0 top-0 z-40 flex items-center justify-end gap-2 px-4 pt-[calc(0.75rem+env(safe-area-inset-top))] sm:px-6">
          <div className="pointer-events-auto">
            <button
              type="button"
              onClick={handleSkipToLogin}
              className="min-h-[44px] sm:min-h-[36px] rounded-md border border-subtle bg-canvas/85 px-3.5 py-1.5 text-xs font-medium text-ink-primary transition hover:bg-surface hover:text-ink-primary active:scale-[0.98]"
            >
              Skip
            </button>
          </div>
        </header>
      )}

      <AnimatePresence mode="wait">
        {/* ================================================================
            STAGE 1: MATCHING SYSTEM SPLASH / INTRO SCREEN
           ================================================================ */}
        {stage === 'entrance' && (
          <motion.section
            key="stage-entrance"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25, ease: 'easeOut' }}
            className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-canvas px-4 pb-[calc(3rem+env(safe-area-inset-bottom))] pt-[calc(4rem+env(safe-area-inset-top))]"
          >
            <div className="relative z-10 mx-auto flex max-w-xs flex-col items-center text-center">
              <img
                src={ridexLogoImg}
                alt="RIDEX app icon"
                className="h-24 w-24 rounded-2xl object-contain"
              />
              <h1 className="mt-5 text-2xl font-semibold tracking-tight text-ink-primary sm:text-3xl">
                RIDEX
              </h1>

              <div className="mt-6 h-1 w-36 overflow-hidden rounded-full bg-raised">
                <motion.div
                  initial={{ width: '0%' }}
                  animate={{ width: '100%' }}
                  transition={{ duration: 0.8, ease: 'linear' }}
                  className="h-full bg-accent"
                />
              </div>
            </div>
          </motion.section>
        )}

        {/* ================================================================
            STAGE 2: MATTE DARK ENGINEERING LOGIN PANEL
           ================================================================ */}
        {stage === 'gateway' && (
          <motion.section
            key="stage-gateway"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-canvas px-4 pb-[calc(2.5rem+env(safe-area-inset-bottom))] pt-[calc(3.5rem+env(safe-area-inset-top))]"
          >
            {/* RIDEX Login Card */}
            <div className="relative z-20 w-full max-w-md">
              <div className="overflow-hidden rounded-lg border border-subtle bg-surface p-4 sm:p-7">
                {/* Card Header */}
                <div className="border-b border-subtle pb-4 text-left">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xl font-semibold text-ink-primary">
                      RIDEX
                    </h2>
                    <span className="rounded border border-subtle bg-canvas px-2 py-0.5 font-mono text-[10px] font-medium text-ink-secondary">
                      BITM · v1.0
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-ink-secondary">
                    Sign in to BITM Campus Access &amp; Mobility
                  </p>
                </div>

                {/* Error Banner */}
                {error && (
                  <div className="mt-4 rounded-md border border-subtle bg-status-danger-tint px-3 py-2 text-xs font-medium text-status-danger-fg">
                    {error}
                  </div>
                )}

                {mode === 'login' ? (
                  <form onSubmit={handleLogin} className="mt-5 space-y-4">
                    {/* Segmented Role Selector */}
                    <div>
                      <div className="grid grid-cols-3 rounded-md border border-subtle bg-canvas p-1">
                        {[
                          { id: 'student', label: 'Student', icon: GraduationCap },
                          { id: 'security', label: 'Security', icon: ShieldCheck },
                          { id: 'admin', label: 'Admin', icon: Building2 },
                        ].map((r) => {
                          const Icon = r.icon;
                          const active = loginRole === r.id;
                          return (
                            <button
                              key={r.id}
                              type="button"
                              onClick={() => switchLoginRole(r.id)}
                              className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded py-2 text-xs font-medium transition active:scale-[0.98] ${
                                active
                                  ? 'bg-raised text-ink-primary border border-subtle'
                                  : 'text-ink-secondary hover:text-ink-primary'
                              }`}
                            >
                              <Icon className={`h-3.5 w-3.5 ${active ? 'text-accent' : ''}`} strokeWidth={1.75} />
                              <span>{r.label}</span>
                            </button>
                          );
                        })}
                      </div>

                      {/* Staff Portals */}
                      <div className="mt-2 flex items-center justify-end gap-1.5 text-[11px]">
                        <span className="font-mono text-ink-tertiary">Staff:</span>
                        {[
                          { id: 'proctor', label: 'Proctor', icon: UserCheck },
                          { id: 'warden', label: 'Warden', icon: ShieldCheck },
                        ].map((sr) => {
                          const Icon = sr.icon;
                          const active = loginRole === sr.id;
                          return (
                            <button
                              key={sr.id}
                              type="button"
                              onClick={() => switchLoginRole(sr.id)}
                              className={`inline-flex min-h-[40px] sm:min-h-[32px] items-center gap-1 rounded-md border px-2.5 py-1 font-medium transition active:scale-[0.98] ${
                                active
                                  ? 'border-accent bg-accent-tint text-ink-primary'
                                  : 'border-subtle bg-canvas text-ink-secondary hover:text-ink-primary'
                              }`}
                            >
                              <Icon className="h-3 w-3" strokeWidth={1.75} />
                              {sr.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* College Email Address */}
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-ink-secondary">
                        Institutional Email or ID
                      </label>
                      <div className="relative">
                        <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-tertiary" strokeWidth={1.75} />
                        <input
                          type="text"
                          required
                          value={loginEmail}
                          onChange={(e) => setLoginEmail(e.target.value)}
                          placeholder={
                            loginRole === 'student'
                              ? 'student@bitm.edu.in or USN'
                              : loginRole === 'security'
                                ? 'security@bitm.edu.in'
                                : loginRole === 'admin'
                                  ? 'admin@bitm.edu.in'
                                  : loginRole === 'proctor'
                                    ? 'meena.desai@bitm.edu.in'
                                    : 'warden.boys@bitm.edu.in'
                          }
                          className={darkInputClass}
                        />
                      </div>
                    </div>

                    {/* Password */}
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-ink-secondary">
                        Password
                      </label>
                      <div className="relative">
                        <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-tertiary" strokeWidth={1.75} />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          value={loginPassword}
                          onChange={(e) => setLoginPassword(e.target.value)}
                          placeholder="Enter password"
                          className="min-h-[44px] w-full rounded-md border border-subtle bg-canvas py-2.5 pl-9 pr-11 text-base sm:text-sm text-ink-primary placeholder:text-ink-tertiary outline-none transition focus:border-accent"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center text-ink-tertiary hover:text-ink-primary"
                          aria-label="Toggle password visibility"
                        >
                          {showPassword ? (
                            <EyeOff className="h-4 w-4" strokeWidth={1.75} />
                          ) : (
                            <Eye className="h-4 w-4" strokeWidth={1.75} />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Primary Crisp White CTA */}
                    <button
                      type="submit"
                      disabled={submitting}
                      className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-accent py-2.5 text-sm font-semibold text-accent-fg transition hover:bg-accent-hover active:scale-[0.98] disabled:opacity-60"
                    >
                      <span>{submitting ? 'Authenticating...' : 'Sign In'}</span>
                      <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
                    </button>

                    {/* Quick Demo Fill (Development Builds Only) */}
                    {import.meta.env.DEV && (
                      <div className="border-t border-subtle pt-3">
                        <p className="mb-2 font-mono text-[10px] font-medium uppercase tracking-wider text-ink-tertiary">
                          Demo Credentials
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {[
                            { id: 'student', label: 'Student' },
                            { id: 'security', label: 'Security' },
                            { id: 'admin', label: 'Admin' },
                            { id: 'proctor', label: 'Proctor' },
                            { id: 'warden', label: 'Warden' },
                          ].map((d) => (
                            <button
                              key={d.id}
                              type="button"
                              onClick={() => handleDemoFill(d.id)}
                              className={`min-h-[40px] sm:min-h-[32px] rounded-md border px-3 py-1.5 text-[11px] font-medium transition active:scale-[0.98] ${
                                loginRole === d.id && loginEmail
                                  ? 'border-accent bg-accent-tint text-ink-primary'
                                  : 'border-subtle bg-canvas text-ink-secondary hover:text-ink-primary'
                              }`}
                            >
                              {d.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </form>
                ) : (
                  <form onSubmit={handleRegister} className="mt-5 space-y-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-ink-secondary">
                          Full Name
                        </label>
                        <div className="relative">
                          <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-tertiary" strokeWidth={1.75} />
                          <input
                            type="text"
                            required
                            value={regForm.name}
                            onChange={(e) => setRegForm({ ...regForm, name: e.target.value })}
                            placeholder="Full name"
                            className="min-h-[44px] w-full rounded-md border border-subtle bg-canvas py-2.5 pl-9 pr-3 text-base sm:text-sm text-ink-primary placeholder:text-ink-tertiary outline-none focus:border-accent"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-ink-secondary">
                          USN
                        </label>
                        <div className="relative">
                          <Hash className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-tertiary" strokeWidth={1.75} />
                          <input
                            type="text"
                            required
                            value={regForm.usn}
                            onChange={(e) =>
                              setRegForm({ ...regForm, usn: e.target.value.toUpperCase() })
                            }
                            placeholder="3BR24CA009"
                            className="min-h-[44px] w-full rounded-md border border-subtle bg-canvas py-2.5 pl-9 pr-3 font-mono text-base sm:text-sm uppercase text-ink-primary placeholder:text-ink-tertiary outline-none focus:border-accent"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-ink-secondary">
                          College Email
                        </label>
                        <input
                          type="email"
                          required
                          value={regForm.email}
                          onChange={(e) => setRegForm({ ...regForm, email: e.target.value })}
                          placeholder="student@bitm.edu.in"
                          className={darkRegInputClass}
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-ink-secondary">
                          Password
                        </label>
                        <input
                          type="password"
                          required
                          value={regForm.password}
                          onChange={(e) => setRegForm({ ...regForm, password: e.target.value })}
                          placeholder="Create password"
                          className={darkRegInputClass}
                        />
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-ink-secondary">
                          Phone Number
                        </label>
                        <div className="relative">
                          <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-tertiary" strokeWidth={1.75} />
                          <input
                            type="tel"
                            required
                            value={regForm.phone}
                            onChange={(e) => setRegForm({ ...regForm, phone: e.target.value })}
                            placeholder="+91 98452 11092"
                            className="min-h-[44px] w-full rounded-md border border-subtle bg-canvas py-2.5 pl-9 pr-3 font-mono text-base sm:text-sm text-ink-primary placeholder:text-ink-tertiary outline-none focus:border-accent"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-ink-secondary">
                          Gender (Ride Pool)
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          {['Male', 'Female'].map((g) => (
                            <button
                              key={g}
                              type="button"
                              onClick={() => setRegForm({ ...regForm, gender: g })}
                              className={`min-h-[44px] rounded-md border py-2 text-xs font-medium transition active:scale-[0.98] ${
                                regForm.gender === g
                                  ? 'border-accent bg-accent-tint text-ink-primary'
                                  : 'border-subtle bg-canvas text-ink-secondary'
                              }`}
                            >
                              {g}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-ink-secondary">
                          Department
                        </label>
                        <select
                          value={regForm.department}
                          onChange={(e) =>
                            setRegForm({ ...regForm, department: e.target.value })
                          }
                          className={darkRegInputClass}
                        >
                          {DEPARTMENTS.map((dept) => (
                            <option key={dept} value={dept} className="bg-surface text-ink-primary">
                              {dept}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-ink-secondary">
                          Vehicle Type
                        </label>
                        <select
                          value={regForm.vehicleType}
                          onChange={(e) =>
                            setRegForm({ ...regForm, vehicleType: e.target.value })
                          }
                          className={darkRegInputClass}
                        >
                          <option value="None" className="bg-surface text-ink-primary">
                            None (Hosteller / Passenger)
                          </option>
                          <option value="Bike" className="bg-surface text-ink-primary">
                            Bike / Scooter
                          </option>
                          <option value="Car" className="bg-surface text-ink-primary">
                            Car
                          </option>
                        </select>
                      </div>
                    </div>

                    {regForm.vehicleType !== 'None' && (
                      <div>
                        <label className="mb-1 block text-xs font-medium text-ink-secondary">
                          Vehicle Registration
                        </label>
                        <input
                          type="text"
                          value={regForm.vehicleModel}
                          onChange={(e) =>
                            setRegForm({ ...regForm, vehicleModel: e.target.value })
                          }
                          placeholder="KA-34 EF 4821"
                          className={`${darkRegInputClass} font-mono`}
                        />
                      </div>
                    )}

                    <button
                      type="submit"
                      className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-accent py-2.5 text-sm font-semibold text-accent-fg transition hover:bg-accent-hover active:scale-[0.98]"
                    >
                      <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />
                      Create Account
                    </button>
                  </form>
                )}

                {/* Card Footer */}
                <div className="mt-5 space-y-1.5 border-t border-subtle pt-3.5 text-center">
                  {mode === 'login' ? (
                    <p className="text-xs text-ink-secondary">
                      New student?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setMode('register');
                          setError('');
                        }}
                        className="font-medium text-accent hover:underline"
                      >
                        Register account
                      </button>
                    </p>
                  ) : (
                    <p className="text-xs text-ink-secondary">
                      Already registered?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setMode('login');
                          setError('');
                        }}
                        className="font-medium text-accent hover:underline"
                      >
                        Back to Sign In
                      </button>
                    </p>
                  )}
                  <p className="font-mono text-[10px] text-ink-tertiary">
                    BITM Ballari · VTU Autonomous
                  </p>
                </div>
              </div>
            </div>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}
