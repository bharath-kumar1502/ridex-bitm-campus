import React, { useState, useRef, useEffect } from 'react';
import {
  Bell,
  LogOut,
  CheckCheck,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  ChevronDown,
  X,
} from 'lucide-react';
import { useIsDesktop } from '../../hooks/useMediaQuery';
import { ROLE_LABELS, PAGE_TITLES } from '../../config/navigation';
import { formatRelativeTime, getInitials } from '../../utils/formatters';
import { IconButton } from './Button';
import { StatusBadge } from './LayoutPrimitives';
import { Modal } from './Modal';

/**
 * Calm adaptive AppShell:
 * - Sidebar darker than dark canvas (#0B0E13 vs #0F1218), light #FFFFFF + subtle border
 * - Active sidebar item = raised background + accent text (no left glow bar)
 * - No hardcoded hex anywhere
 */
export function AppShell({
  navItems,
  activeTab,
  onTabChange,
  activeRole,
  currentUser,
  pendingPassCount = 0,
  isOnline = true,
  supabaseStatus = 'live',
  roleNotifications = [],
  unreadCount = 0,
  onMarkNotificationRead,
  onMarkAllRead,
  onSync,
  onLogout,
  toasts = [],
  onDismissToast,
  fullHeightDesktop = false,
  children,
}) {
  const isDesktop = useIsDesktop();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const notifRef = useRef(null);
  const userMenuRef = useRef(null);

  const pageTitle = PAGE_TITLES[activeTab] || 'RIDEX';
  const roleLabel = ROLE_LABELS[activeRole] || 'User';

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (notifRef.current && !notifRef.current.contains(e.target)) setNotifOpen(false);
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) setUserMenuOpen(false);
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        setNotifOpen(false);
        setUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const handleToggleSidebar = () => {
    setSidebarCollapsed((prev) => !prev);
    setTimeout(() => {
      window.dispatchEvent(new Event('resize'));
    }, 180);
  };

  const handleSyncClick = async () => {
    if (!onSync || syncing) return;
    setSyncing(true);
    await onSync();
    setTimeout(() => setSyncing(false), 350);
  };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-canvas text-ink-primary lg:flex">
      {/* Desktop Sidebar */}
      {isDesktop && (
        <aside
          aria-label="Primary sidebar navigation"
          className={`sticky top-0 z-30 flex h-[100dvh] shrink-0 flex-col border-r border-subtle bg-sidebar transition-[width] duration-150 ${
            sidebarCollapsed ? 'w-[64px]' : 'w-[240px]'
          }`}
        >
          <div className="flex h-14 shrink-0 items-center justify-between border-b border-divider px-3">
            {!sidebarCollapsed && (
              <div className="flex min-w-0 items-center gap-2 pl-1">
                <span className="truncate text-[17px] font-semibold text-ink-primary">
                  RIDEX
                </span>
                <span className="rounded-badge bg-raised px-1.5 py-0.5 font-mono text-[11px] font-medium text-ink-secondary">
                  BITM
                </span>
              </div>
            )}
            <IconButton
              label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              variant="ghost"
              onClick={handleToggleSidebar}
              className={sidebarCollapsed ? 'mx-auto' : ''}
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" strokeWidth={1.75} />
              ) : (
                <PanelLeftClose className="h-4 w-4" strokeWidth={1.75} />
              )}
            </IconButton>
          </div>

          <nav className="flex-1 space-y-1 overflow-y-auto px-2 py-3">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const showBadge =
                (item.id === 'security' || item.id === 'warden') && pendingPassCount > 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onTabChange(item.id)}
                  title={sidebarCollapsed ? item.label : undefined}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex min-h-[40px] w-full items-center rounded-control px-3 text-[14px] font-medium transition-colors duration-100 ${
                    sidebarCollapsed ? 'justify-center px-0' : 'justify-between'
                  } ${
                    isActive
                      ? 'bg-raised text-accent'
                      : 'text-ink-secondary hover-surface hover-text'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </span>
                  {!sidebarCollapsed && showBadge && (
                    <span className="rounded-badge bg-accent-tint px-1.5 py-0.5 font-mono text-[11px] text-accent tabular-nums">
                      {pendingPassCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="shrink-0 border-t border-divider p-3">
            <div className="flex items-center justify-between gap-2">
              <div className={`flex min-w-0 items-center gap-2 ${sidebarCollapsed ? 'mx-auto' : ''}`}>
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    isOnline && supabaseStatus !== 'error' ? 'bg-status-success' : 'bg-status-danger'
                  }`}
                />
                {!sidebarCollapsed && (
                  <span className="truncate text-[12px] text-ink-secondary">
                    {isOnline && supabaseStatus !== 'error' ? 'Cloud Live' : 'Offline'}
                  </span>
                )}
              </div>
              {!sidebarCollapsed && (
                <IconButton label="Refresh live data" variant="ghost" onClick={handleSyncClick}>
                  <RotateCcw
                    className={`h-3.5 w-3.5 ${syncing ? 'animate-spin text-accent' : ''}`}
                    strokeWidth={1.75}
                  />
                </IconButton>
              )}
            </div>
          </div>
        </aside>
      )}

      {/* Main Content Shell */}
      <div className="flex min-h-screen w-full max-w-full min-w-0 flex-1 flex-col">
        <header className="pt-safe sticky top-0 z-30 shrink-0 border-b border-divider bg-canvas">
          <div className="flex h-12 items-center justify-between gap-3 px-4 md:px-6 lg:h-14 lg:px-8">
            <h1 className="min-w-0 truncate text-[20px] font-semibold leading-7 text-ink-primary lg:text-[22px]">
              {pageTitle}
            </h1>

            {!isDesktop && (
              <div className="relative shrink-0">
                <IconButton
                  label="Open notifications"
                  variant="ghost"
                  onClick={() => setNotifOpen(true)}
                >
                  <Bell className="h-5 w-5" strokeWidth={1.75} />
                  {unreadCount > 0 && (
                    <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-accent" />
                  )}
                </IconButton>
              </div>
            )}

            {isDesktop && (
              <div className="flex shrink-0 items-center gap-2">
                <div className="relative" ref={notifRef}>
                  <IconButton
                    label="Notifications"
                    variant="secondary"
                    onClick={() => {
                      setNotifOpen((v) => !v);
                      setUserMenuOpen(false);
                    }}
                  >
                    <Bell className="h-4 w-4" strokeWidth={1.75} />
                    {unreadCount > 0 && (
                      <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-accent" />
                    )}
                  </IconButton>

                  {notifOpen && (
                    <div className="absolute right-0 mt-2 w-[360px] overflow-hidden rounded-card border border-subtle bg-surface">
                      <div className="flex items-center justify-between border-b border-divider px-4 py-3">
                        <div>
                          <p className="text-[13px] font-semibold text-ink-primary">
                            Notifications
                          </p>
                          <p className="text-[12px] text-ink-tertiary">
                            <span className="font-mono tabular-nums">{unreadCount}</span> unread
                          </p>
                        </div>
                        {unreadCount > 0 && (
                          <button
                            type="button"
                            onClick={onMarkAllRead}
                            className="inline-flex items-center gap-1 rounded-control px-2 py-1 text-[12px] font-medium text-accent hover-surface"
                          >
                            <CheckCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
                            Mark read
                          </button>
                        )}
                      </div>
                      <div className="max-h-72 divide-y divide-divider overflow-y-auto">
                        {roleNotifications.length === 0 ? (
                          <p className="px-4 py-6 text-center text-[13px] text-ink-tertiary">
                            No notifications yet.
                          </p>
                        ) : (
                          roleNotifications.map((n) => (
                            <button
                              key={n.id}
                              type="button"
                              onClick={() => onMarkNotificationRead(n.id)}
                              className={`flex w-full items-start gap-2.5 px-4 py-3 text-left transition-colors duration-100 hover-surface ${
                                !n.read ? 'bg-raised/60' : ''
                              }`}
                            >
                              <span
                                className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                                  n.read ? 'bg-ink-tertiary' : 'bg-accent'
                                }`}
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate text-[13px] font-medium text-ink-primary">
                                    {n.title}
                                  </span>
                                  <span className="shrink-0 font-mono text-[11px] text-ink-tertiary tabular-nums">
                                    {formatRelativeTime(n.timestamp)}
                                  </span>
                                </div>
                                <p className="mt-0.5 text-[12px] text-ink-secondary">{n.message}</p>
                              </div>
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="relative" ref={userMenuRef}>
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen((v) => !v);
                      setNotifOpen(false);
                    }}
                    className="flex h-9 items-center gap-2 rounded-control border border-subtle bg-surface px-2.5 text-[13px] transition-colors duration-100 hover-surface"
                  >
                    <span className="flex h-6 w-6 items-center justify-center rounded-badge bg-raised font-mono text-[11px] font-medium text-ink-primary">
                      {getInitials(currentUser.name)}
                    </span>
                    <span className="max-w-[140px] truncate font-medium text-ink-primary">
                      {currentUser.name}
                    </span>
                    <StatusBadge label={roleLabel} tone="neutral" />
                    <ChevronDown className="h-3.5 w-3.5 text-ink-secondary" strokeWidth={1.75} />
                  </button>

                  {userMenuOpen && (
                    <div className="absolute right-0 mt-2 w-56 overflow-hidden rounded-card border border-subtle bg-surface">
                      <div className="border-b border-divider px-3.5 py-2.5">
                        <p className="truncate text-[13px] font-medium text-ink-primary">
                          {currentUser.name}
                        </p>
                        <p className="select-text truncate font-mono text-[12px] text-ink-secondary tabular-nums">
                          {currentUser.usn || currentUser.staffId || currentUser.badgeId}
                        </p>
                      </div>
                      <div className="p-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setUserMenuOpen(false);
                            onTabChange('profile');
                          }}
                          className="flex min-h-[36px] w-full items-center rounded-control px-2.5 text-[13px] font-medium text-ink-primary hover-surface"
                        >
                          Profile &amp; Theme
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setUserMenuOpen(false);
                            onLogout();
                          }}
                          className="flex min-h-[36px] w-full items-center gap-2 rounded-control px-2.5 text-[13px] font-medium text-status-danger-fg hover-surface"
                        >
                          <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} />
                          Sign Out
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </header>

        <main
          className={`w-full max-w-full min-w-0 flex-1 ${
            isDesktop
              ? fullHeightDesktop
                ? 'h-[calc(100dvh-56px)] overflow-hidden'
                : 'pb-8'
              : 'pb-[calc(56px+env(safe-area-inset-bottom))]'
          }`}
        >
          {children}
        </main>
      </div>

      {/* Mobile / Tablet Bottom Nav */}
      {!isDesktop && (
        <nav
          aria-label="Mobile bottom navigation"
          className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-divider bg-sidebar"
        >
          <div className="flex h-14 items-stretch px-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const showBadge =
                (item.id === 'security' || item.id === 'warden') && pendingPassCount > 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onTabChange(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative flex flex-1 min-w-0 flex-col items-center justify-center gap-1 transition-colors duration-100 active:bg-raised ${
                    isActive ? 'text-accent' : 'text-ink-tertiary'
                  }`}
                >
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 top-0 h-[2px] bg-accent"
                    />
                  )}
                  <span className="relative">
                    <Icon className="h-5 w-5" strokeWidth={1.75} />
                    {showBadge && (
                      <span className="absolute -right-2 -top-1 rounded-badge bg-accent px-1 font-mono text-[10px] leading-tight text-accent-fg tabular-nums">
                        {pendingPassCount}
                      </span>
                    )}
                  </span>
                  <span className="truncate text-[11px] font-medium leading-none">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {!isDesktop && (
        <Modal
          open={notifOpen}
          onClose={() => setNotifOpen(false)}
          title="Notifications"
          subtitle={`${unreadCount} unread`}
          footer={
            unreadCount > 0 ? (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-control border border-subtle bg-raised text-[13px] font-medium text-ink-primary active:opacity-90"
              >
                <CheckCheck className="h-4 w-4 text-accent" strokeWidth={1.75} />
                Mark all read
              </button>
            ) : null
          }
        >
          {roleNotifications.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-ink-tertiary">
              No notifications yet.
            </p>
          ) : (
            <div className="divide-y divide-divider">
              {roleNotifications.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => onMarkNotificationRead(n.id)}
                  className="flex min-h-[52px] w-full items-start gap-3 py-3 text-left active:bg-raised"
                >
                  <span
                    className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                      n.read ? 'bg-ink-tertiary' : 'bg-accent'
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13px] font-medium text-ink-primary">
                        {n.title}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-ink-tertiary tabular-nums">
                        {formatRelativeTime(n.timestamp)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[12px] text-ink-secondary">{n.message}</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </Modal>
      )}

      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed bottom-[calc(56px+env(safe-area-inset-bottom)+12px)] left-1/2 z-50 flex w-[calc(100%-32px)] max-w-sm -translate-x-1/2 flex-col gap-2 lg:bottom-5 lg:left-auto lg:right-5 lg:w-96 lg:translate-x-0"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="pointer-events-auto flex items-start gap-2.5 rounded-card border border-subtle bg-raised px-3.5 py-3 text-[13px] text-ink-primary"
            >
              <span
                className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                  toast.type === 'success'
                    ? 'bg-status-success'
                    : toast.type === 'error'
                      ? 'bg-status-danger'
                      : 'bg-accent'
                }`}
              />
              <div className="min-w-0 flex-1">
                <p className="font-medium text-ink-primary">{toast.title}</p>
                {toast.message && (
                  <p className="mt-0.5 text-[12px] text-ink-secondary">{toast.message}</p>
                )}
              </div>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => onDismissToast(toast.id)}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-ink-secondary hover-surface hover-text"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
