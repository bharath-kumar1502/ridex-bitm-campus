import {
  LayoutDashboard,
  Car,
  QrCode,
  UserCircle,
  Bell,
  UserCheck,
  ShieldCheck,
  Building2,
} from 'lucide-react';

/**
 * Single source of truth for navigation items across mobile bottom nav and desktop sidebar.
 */
export const ROLE_NAV_CONFIG = {
  student: [
    { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
    { id: 'rides', label: 'Ride Pool', icon: Car },
    { id: 'checkout', label: 'Gate Pass', icon: QrCode },
    { id: 'profile', label: 'Profile', icon: UserCircle },
  ],
  proctor: [
    { id: 'proctor', label: 'Exit Alerts', icon: Bell },
    { id: 'proctorees', label: 'Students', icon: UserCheck },
    { id: 'profile', label: 'Profile', icon: UserCircle },
  ],
  security: [
    { id: 'security', label: 'Gate Control', icon: ShieldCheck },
    { id: 'profile', label: 'Profile', icon: UserCircle },
  ],
  warden: [
    { id: 'warden', label: 'Approvals', icon: ShieldCheck },
    { id: 'profile', label: 'Profile', icon: UserCircle },
  ],
  admin: [
    { id: 'admin', label: 'Console', icon: Building2 },
    { id: 'rides', label: 'Ride Pool', icon: Car },
    { id: 'profile', label: 'Profile', icon: UserCircle },
  ],
};

export const ROLE_LABELS = {
  student: 'Student',
  proctor: 'Proctor',
  warden: 'Warden',
  security: 'Security',
  admin: 'Admin',
};

export const PAGE_TITLES = {
  dashboard: 'Home',
  rides: 'Ride Pool',
  checkout: 'Gate Pass',
  profile: 'Profile',
  proctor: 'Exit Alerts',
  proctorees: 'Students',
  warden: 'Approvals',
  security: 'Gate Control',
  admin: 'Admin Console',
};
