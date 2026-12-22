import React from 'react';
import { useApp } from '../context/AppContext';
import { ROLE_NAV_CONFIG } from '../config/navigation';
import { AppShell } from './ui';

export default function Layout({ children }) {
  const {
    currentUser,
    activeRole,
    activeTab,
    setActiveTab,
    logout,
    roleNotifications,
    unreadCount,
    markNotificationRead,
    markAllNotificationsRead,
    toasts,
    removeToast,
    isOnline,
    supabaseStatus,
    syncStudentsFromSupabase,
    gatePasses,
  } = useApp();

  const navItems = ROLE_NAV_CONFIG[activeRole] || ROLE_NAV_CONFIG.student;

  const pendingPassCount =
    activeRole === 'warden'
      ? gatePasses.filter(
          (p) =>
            p.studentResidenceType === 'Hosteller' &&
            p.studentGender === (currentUser.genderScope || 'Male') &&
            p.wardenApprovalStatus === 'PENDING_WARDEN'
        ).length
      : gatePasses.filter(
          (p) =>
            p.status === 'PENDING' &&
            (p.studentResidenceType !== 'Hosteller' ||
              p.wardenApprovalStatus === 'WARDEN_APPROVED')
        ).length;

  return (
    <AppShell
      navItems={navItems}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      activeRole={activeRole}
      currentUser={currentUser}
      pendingPassCount={pendingPassCount}
      isOnline={isOnline}
      supabaseStatus={supabaseStatus}
      roleNotifications={roleNotifications}
      unreadCount={unreadCount}
      onMarkNotificationRead={markNotificationRead}
      onMarkAllRead={markAllNotificationsRead}
      onSync={() => syncStudentsFromSupabase(activeRole, currentUser)}
      onLogout={logout}
      toasts={toasts}
      onDismissToast={removeToast}
      fullHeightDesktop={activeTab === 'rides'}
    >
      {children}
    </AppShell>
  );
}
