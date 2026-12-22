import { BALLARI_LOCATIONS } from './ballariLocations';

export { BALLARI_LOCATIONS };

export const DEPARTMENTS = [
  'MCA (Computer Applications)',
  'CSE (Computer Science)',
  'ISE (Information Science)',
  'ECE (Electronics & Comm.)',
  'AI & ML',
  'Mechanical Engineering',
  'Civil Engineering',
  'MBA',
];

export const CHECKOUT_REASONS = [
  { id: 'Home', label: 'Home', desc: 'Returning to residence / hostel' },
  { id: 'Medical', label: 'Medical', desc: 'Clinic, pharmacy, or hospital visit' },
  { id: 'Personal Work', label: 'Personal Work', desc: 'Bank, errands, or family task' },
  { id: 'Lunch/Market', label: 'Lunch/Market', desc: 'Quick meal or essentials run' },
  { id: 'Official Event', label: 'Official Event', desc: 'Hackathon, seminar, or college duty' },
];

export function buildEmptyInitialState() {
  return {
    students: [],
    staff: [],
    wardens: [],
    securityPersonnel: [],
    admins: [],
    proctorAssignments: [],
    proctorNotifications: [],
    parentSmsLogs: [],
    rideRequests: [],
    gatePasses: [],
    notifications: [],
    users: {
      student: null,
      warden: null,
      security: null,
      admin: null,
      proctor: null,
    },
  };
}
