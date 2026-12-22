export const GATE_QR_ROTATE_SECONDS = 25;
export const GATE_QR_MAX_AGE_SECONDS = 40;
export const GATE_QR_FETCH_AHEAD_SECONDS = 3;
export const GATE_RADIUS_METERS = 150;

export const GATE_TOKEN_REPLAY_TTL_SECONDS = 90;

// Conservative server-side biometric policy constants (also mirrored in Edge Functions)
export const FACE_MODEL_VERSION = 'buffalo_s_arcface_r50_v1';
export const FACE_MATCH_THRESHOLD = 0.62;
export const FACE_REVIEW_BAND = 0.5;
export const LIVENESS_REQUIRED = true;
export const AUTO_APPROVE_STRONG_MATCH = false; // Phase 1: security confirms every scan
export const MAX_FACE_FAILURES_10M = 3;
export const AUDIT_THUMBNAIL_TTL_DAYS = 30;

export const ENROLLMENT_POSES = [
  { id: 'front', label: 'Look straight ahead', short: 'Front' },
  { id: 'left', label: 'Turn slightly left', short: 'Left' },
  { id: 'right', label: 'Turn slightly right', short: 'Right' },
];

export const LIVENESS_CHALLENGES = [
  { id: 'blink', label: 'Blink both eyes once' },
  { id: 'turn_left', label: 'Turn your head slightly left' },
  { id: 'turn_right', label: 'Turn your head slightly right' },
  { id: 'smile', label: 'Smile naturally' },
];

// Verified BITM Main Gate #1 coordinates (Allipura, NH-67, Ballari)
export const BITM_MAIN_GATE = {
  gateId: 'BITM-MAIN-GATE-1',
  checkpoint: 'BITM Main Gate #1',
  lat: 15.1682,
  lng: 76.8506,
};

export const DEFAULT_GATE_ID = BITM_MAIN_GATE.gateId;
