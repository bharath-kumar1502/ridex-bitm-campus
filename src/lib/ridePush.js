import { Capacitor, registerPlugin } from '@capacitor/core';
import { supabase } from './supabaseClient';

const ApkInstaller = registerPlugin('ApkInstaller');

let registeredToken = null;
let listenersAttached = false;
let cachedFirebaseReady = null;

async function isFirebaseConfigured() {
  if (!Capacitor.isNativePlatform()) return false;
  if (cachedFirebaseReady !== null) return cachedFirebaseReady;
  if (Capacitor.getPlatform() !== 'android') {
    cachedFirebaseReady = false;
    return false;
  }
  try {
    const res = await ApkInstaller.isFirebaseConfigured();
    cachedFirebaseReady = Boolean(res?.configured);
  } catch {
    cachedFirebaseReady = false;
  }
  return cachedFirebaseReady;
}

async function getPushPlugin() {
  const mod = await import('@capacitor/push-notifications');
  return mod.PushNotifications;
}

async function attachListenersAndRegister(PushNotifications, onPushAction) {
  const firebaseReady = await isFirebaseConfigured();
  if (!firebaseReady) {
    return {
      ok: false,
      status: 'firebase-unconfigured',
      message: 'Live in-app ride updates are active; background push requires Firebase setup.',
    };
  }

  try {
    await PushNotifications.createChannel?.({
      id: 'ridex_rides',
      name: 'RIDEX Ride Alerts',
      description: 'Live ride requests, arrival alerts, and safety updates',
      importance: 5,
      visibility: 1,
    }).catch(() => {});

    if (!listenersAttached) {
      listenersAttached = true;
      await PushNotifications.addListener('registration', async (tokenObj) => {
        const tok = String(tokenObj?.value || '').trim();
        if (!tok) return;
        registeredToken = tok;
        try {
          await supabase?.functions.invoke('rider-presence', {
            body: { action: 'register_push', token: tok, platform: Capacitor.getPlatform() },
          });
        } catch {
          // Ignore network upload errors while offline
        }
      });

      await PushNotifications.addListener('registrationError', () => {
        // Never throw on token registration errors
      });

      await PushNotifications.addListener('pushNotificationActionPerformed', (notification) => {
        const data = notification?.notification?.data || {};
        onPushAction?.(data);
      });
    }

    await PushNotifications.register();
    return { ok: true, status: 'registered', token: registeredToken };
  } catch {
    return {
      ok: false,
      status: 'error',
      message: 'Push registration unavailable; live in-app updates remain active.',
    };
  }
}

/**
 * Silent check: never opens OS permission dialogs and never calls PushNotifications.register()
 * unless both notification permission is already granted AND Firebase google-services.json is bundled.
 */
export async function registerPushIfPermitted(onPushAction) {
  if (!Capacitor.isNativePlatform()) {
    return { ok: false, status: 'web' };
  }
  try {
    const firebaseReady = await isFirebaseConfigured();
    if (!firebaseReady) {
      return {
        ok: false,
        status: 'firebase-unconfigured',
        message: 'Live in-app ride updates are active; background push requires Firebase setup.',
      };
    }

    const PushNotifications = await getPushPlugin();
    const perm = await PushNotifications.checkPermissions();
    if (perm?.receive !== 'granted') {
      return { ok: false, status: perm?.receive || 'prompt' };
    }
    return await attachListenersAndRegister(PushNotifications, onPushAction);
  } catch {
    return {
      ok: false,
      status: 'error',
      message: 'Push alerts unavailable right now.',
    };
  }
}

export async function getRidePushStatus() {
  if (!Capacitor.isNativePlatform()) {
    return { permission: 'web', firebaseReady: false };
  }
  try {
    const [firebaseReady, PushNotifications] = await Promise.all([
      isFirebaseConfigured(),
      getPushPlugin(),
    ]);
    const perm = await PushNotifications.checkPermissions();
    return {
      permission: perm?.receive || 'prompt',
      firebaseReady,
    };
  } catch {
    return { permission: 'error', firebaseReady: false };
  }
}

/**
 * Explicit user-triggered notification opt-in (called from Profile or Ride Request/Go Online).
 * Requests Android notification permission safely and registers only when Firebase is configured.
 */
export async function requestRidePushAlerts(onPushAction) {
  if (!Capacitor.isNativePlatform()) {
    return {
      ok: false,
      status: 'web',
      message: 'Browser uses live in-app alerts.',
    };
  }
  try {
    const PushNotifications = await getPushPlugin();
    let perm = await PushNotifications.checkPermissions();
    if (perm?.receive === 'prompt' || perm?.receive === 'prompt-with-rationale') {
      perm = await PushNotifications.requestPermissions();
    }
    if (perm?.receive !== 'granted') {
      return {
        ok: false,
        status: 'denied',
        message: 'Notification permission denied. Live updates will still show in-app.',
      };
    }

    return await attachListenersAndRegister(PushNotifications, onPushAction);
  } catch {
    return {
      ok: false,
      status: 'error',
      message: 'Could not enable push alerts; live updates remain active.',
    };
  }
}
