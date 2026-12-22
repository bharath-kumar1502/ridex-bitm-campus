import React, { Suspense, lazy, useEffect, useState } from 'react';
import { WifiOff, RefreshCw } from 'lucide-react';
import { ThemeProvider } from './context/ThemeContext';
import { AppProvider, useApp } from './context/AppContext';
import Layout from './components/Layout';
import AuthPage from './pages/AuthPage';
import UpdatePrompt from './components/UpdatePrompt';
import { Screen, Card, Button, Skeleton } from './components/ui';

const StudentDashboard = lazy(() => import('./pages/student/StudentDashboard'));
const preloadRidePool = () => import('./pages/student/RideSharingPage');
const RideSharingPage = lazy(preloadRidePool);
const DigitalCheckoutPage = lazy(() => import('./pages/student/DigitalCheckoutPage'));
const ProfilePage = lazy(() => import('./pages/student/ProfilePage'));
const WardenPortal = lazy(() => import('./pages/warden/WardenPortal'));
const SecurityPortal = lazy(() => import('./pages/security/SecurityPortal'));
const AdminPortal = lazy(() => import('./pages/admin/AdminPortal'));
const ProctorPortal = lazy(() => import('./pages/proctor/ProctorPortal'));
const SharedTripView = lazy(() => import('./components/ride/SharedTripView'));

function PageLoader() {
  return (
    <Screen className="space-y-4">
      <Card padding="md" className="space-y-3">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-4 w-64" />
      </Card>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
      <Card padding="lg" className="space-y-3">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-28" />
      </Card>
    </Screen>
  );
}

function OfflineBlockerOverlay({ onRetry }) {
  const [checking, setChecking] = useState(false);

  const handleRetry = async () => {
    setChecking(true);
    await onRetry();
    setChecking(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--overlay-scrim)] p-4">
      <Card padding="lg" className="w-full max-w-md text-center">
        <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-control bg-status-danger-tint text-status-danger-fg">
          <WifiOff className="h-5 w-5" strokeWidth={1.75} />
        </div>
        <h2 className="mt-4 text-[17px] font-semibold text-ink-primary">
          No Internet Connection
        </h2>
        <p className="mt-2 text-[14px] leading-5 text-ink-secondary">
          RIDEX needs an active Wi-Fi or mobile data connection to sign in and sync with BITM Cloud.
        </p>
        <div className="mt-5">
          <Button
            variant="primary"
            size="cta"
            fullWidth
            onClick={handleRetry}
            disabled={checking}
          >
            <RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} strokeWidth={1.75} />
            {checking ? 'Checking Connection...' : 'Retry Connection'}
          </Button>
        </div>
      </Card>
    </div>
  );
}

function AppShell() {
  const { isAuthenticated, activeRole, activeTab, isOnline, isSupabaseConfigured, retryConnection } = useApp();
  const offlineBlocked = isSupabaseConfigured && !isOnline;
  const supportsRidePool = activeRole === 'student' || activeRole === 'admin';

  // Idle-prefetch Ride Pool route chunk after Home renders (maplibre loads with MapView inside Ride Pool)
  useEffect(() => {
    if (!isAuthenticated || !supportsRidePool) return undefined;
    const prefetch = () => {
      preloadRidePool().catch(() => {});
    };
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(prefetch, { timeout: 2500 });
      return () => window.cancelIdleCallback?.(id);
    }
    const timer = setTimeout(prefetch, 900);
    return () => clearTimeout(timer);
  }, [isAuthenticated, supportsRidePool]);

  if (!isAuthenticated) {
    return (
      <>
        <AuthPage />
        {offlineBlocked && <OfflineBlockerOverlay onRetry={retryConnection} />}
        <UpdatePrompt />
      </>
    );
  }

  const renderPage = () => {
    if (activeTab === 'profile') {
      return <ProfilePage />;
    }

    if (activeRole === 'proctor') {
      return <ProctorPortal />;
    }

    if (activeRole === 'warden') {
      return <WardenPortal />;
    }

    if (activeRole === 'security') {
      return <SecurityPortal />;
    }

    if (activeRole === 'admin') {
      if (activeTab === 'rides') return <RideSharingPage />;
      return <AdminPortal />;
    }

    switch (activeTab) {
      case 'rides':
        return <RideSharingPage />;
      case 'checkout':
        return <DigitalCheckoutPage />;
      case 'profile':
        return <ProfilePage />;
      case 'dashboard':
      default:
        return <StudentDashboard />;
    }
  };

  return (
    <Layout>
      <Suspense fallback={<PageLoader />}>{renderPage()}</Suspense>
      {offlineBlocked && <OfflineBlockerOverlay onRetry={retryConnection} />}
      <UpdatePrompt />
    </Layout>
  );
}

export default function App() {
  const sharedTripToken =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('trip')?.trim() || ''
      : '';

  if (sharedTripToken) {
    return (
      <ThemeProvider>
        <Suspense fallback={<PageLoader />}>
          <SharedTripView token={sharedTripToken} />
        </Suspense>
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider>
      <AppProvider>
        <AppShell />
      </AppProvider>
    </ThemeProvider>
  );
}
