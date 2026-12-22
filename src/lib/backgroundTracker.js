import { Capacitor, registerPlugin } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';

const BackgroundGeolocation = registerPlugin('BackgroundGeolocation');

async function hasGrantedLocationPermission() {
  if (!Capacitor.isNativePlatform()) return true;
  try {
    const perm = await Geolocation.checkPermissions();
    return (
      perm?.location === 'granted' || perm?.coarseLocation === 'granted'
    );
  } catch {
    return false;
  }
}

/**
 * Starts continuous foreground-service GPS tracking on Android (survives locked screen)
 * strictly AFTER location permission has already been granted, or watchPosition on web.
 */
export async function startContinuousLocationTracker({
  mode = 'presence', // 'presence' | 'ride'
  onLocation,
  onError,
}) {
  let active = true;
  let watcherId = null;
  let webWatchId = null;

  const isRide = mode === 'ride';
  const title = isRide ? 'RIDEX Trip Live Tracking' : 'RIDEX Rider Online';
  const message = isRide
    ? 'Sharing live location with your matched peer while trip is active.'
    : 'Ready for nearby same-gender campus ride requests.';

  const stop = async () => {
    active = false;
    if (watcherId) {
      try {
        await BackgroundGeolocation.removeWatcher({ id: watcherId });
      } catch {
        // ignore cleanup
      }
      watcherId = null;
    }
    if (webWatchId != null && typeof navigator !== 'undefined' && navigator.geolocation) {
      try {
        navigator.geolocation.clearWatch(webWatchId);
      } catch {
        // ignore
      }
      webWatchId = null;
    }
  };

  if (Capacitor.isNativePlatform()) {
    const granted = await hasGrantedLocationPermission();
    if (!granted) {
      onError?.(new Error('Location permission is required for live rider tracking.'));
      return stop;
    }

    try {
      watcherId = await BackgroundGeolocation.addWatcher(
        {
          backgroundTitle: title,
          backgroundMessage: message,
          requestPermissions: false,
          stale: false,
          distanceFilter: isRide ? 5 : 15,
        },
        (location, error) => {
          if (!active) return;
          if (error) {
            onError?.(error);
            return;
          }
          if (
            location &&
            Number.isFinite(location.latitude) &&
            Number.isFinite(location.longitude)
          ) {
            onLocation?.({
              lat: Number(location.latitude),
              lng: Number(location.longitude),
              heading: Number.isFinite(location.bearing) ? Number(location.bearing) : null,
            });
          }
        }
      );
      return stop;
    } catch {
      // Fallback cleanly to foreground Geolocation watchPosition if foreground service is blocked
    }
  }

  try {
    if (Capacitor.isNativePlatform()) {
      const granted = await hasGrantedLocationPermission();
      if (!granted) {
        onError?.(new Error('Location permission is required for live tracking.'));
        return stop;
      }
      const watchHandle = await Geolocation.watchPosition(
        { enableHighAccuracy: isRide, timeout: 10000, maximumAge: isRide ? 0 : 10000 },
        (pos, err) => {
          if (!active) return;
          if (err) {
            onError?.(err);
            return;
          }
          if (pos?.coords) {
            onLocation?.({
              lat: Number(pos.coords.latitude),
              lng: Number(pos.coords.longitude),
              heading: Number.isFinite(pos.coords.heading) ? Number(pos.coords.heading) : null,
            });
          }
        }
      );
      return async () => {
        active = false;
        try {
          await Geolocation.clearWatch({ id: watchHandle });
        } catch {
          // ignore
        }
      };
    }

    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      webWatchId = navigator.geolocation.watchPosition(
        (pos) => {
          if (!active || !pos?.coords) return;
          onLocation?.({
            lat: Number(pos.coords.latitude),
            lng: Number(pos.coords.longitude),
            heading: Number.isFinite(pos.coords.heading) ? Number(pos.coords.heading) : null,
          });
        },
        (err) => {
          if (active) onError?.(err);
        },
        { enableHighAccuracy: isRide, timeout: 10000, maximumAge: isRide ? 0 : 10000 }
      );
    }
  } catch (err) {
    onError?.(err);
  }

  return stop;
}
