import { Capacitor } from '@capacitor/core';

const DEVICE_ID_STORAGE_KEY = 'ridex_device_id';

function generateDeviceId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function getOrCreateDeviceId() {
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing) return existing;
    const created = generateDeviceId();
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return generateDeviceId();
  }
}

/**
 * Collects device metadata sent during gate/face verification requests.
 */
export async function getDeviceBindingMetadata() {
  const platform = Capacitor.getPlatform ? Capacitor.getPlatform() : 'web';
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  const deviceModel =
    nav?.userAgentData?.model ||
    nav?.platform ||
    (platform === 'web' ? 'Web Browser' : platform);

  return {
    deviceId: getOrCreateDeviceId(),
    deviceModel,
    platform,
    integrityToken: null,
  };
}
