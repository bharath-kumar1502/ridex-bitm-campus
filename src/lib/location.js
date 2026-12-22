import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import {
  BALLARI_CITY_CENTER,
  findNearestBallariPlace,
  haversineKm,
} from '../data/ballariLocations';
import { markRidePoolPerf } from './mapPerf';

const MAX_BALLARI_RADIUS_KM = 35;
const LAST_GPS_STORAGE_KEY = 'ridex_last_gps_v1';
const LAST_GPS_MAX_AGE_MS = 30 * 60 * 1000;

export function getCachedGpsPosition() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LAST_GPS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !Number.isFinite(parsed?.lat) ||
      !Number.isFinite(parsed?.lng) ||
      !Number.isFinite(parsed?.ts)
    ) {
      return null;
    }
    if (Date.now() - parsed.ts > LAST_GPS_MAX_AGE_MS) return null;
    return {
      lat: parsed.lat,
      lng: parsed.lng,
      accuracy: parsed.accuracy ?? null,
      cached: true,
    };
  } catch {
    return null;
  }
}

function saveCachedGpsPosition(pos) {
  if (typeof window === 'undefined' || !pos) return;
  try {
    localStorage.setItem(
      LAST_GPS_STORAGE_KEY,
      JSON.stringify({
        lat: pos.lat,
        lng: pos.lng,
        accuracy: pos.accuracy ?? null,
        ts: Date.now(),
      })
    );
  } catch {
    // ignore quota errors
  }
}

function browserGetCurrentPosition(options = {}) {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Geolocation is not supported on this device or browser.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

async function readSingleGpsFix(options) {
  if (Capacitor.isNativePlatform()) {
    return Geolocation.getCurrentPosition(options);
  }
  try {
    return await Geolocation.getCurrentPosition(options);
  } catch {
    return browserGetCurrentPosition(options);
  }
}

async function ensureGpsPermission() {
  if (!Capacitor.isNativePlatform()) return;
  const permStatus = await Geolocation.requestPermissions();
  const granted =
    permStatus?.location === 'granted' || permStatus?.coarseLocation === 'granted';
  if (!granted) {
    throw new Error('Location permission denied. Enable GPS for RIDEX in Settings.');
  }
}

function toNormalizedPos(rawPos) {
  return {
    lat: Number(rawPos.coords.latitude.toFixed(6)),
    lng: Number(rawPos.coords.longitude.toFixed(6)),
    accuracy: rawPos.coords.accuracy ?? null,
  };
}

/**
 * Non-stalling 2-stage GPS acquisition:
 * 1) Fast coarse fix (`enableHighAccuracy: false, timeout: 4000, maximumAge: 60000`)
 * 2) Background fine fix (`enableHighAccuracy: true, timeout: 10000, maximumAge: 0`)
 * Caches last known coordinates in localStorage.
 */
export async function acquireTwoPhaseGpsPosition({ onCoarseFix, onRefinedFix } = {}) {
  await ensureGpsPermission();

  let coarsePos = null;
  try {
    const rawCoarse = await readSingleGpsFix({
      enableHighAccuracy: false,
      timeout: 4000,
      maximumAge: 60000,
    });
    coarsePos = toNormalizedPos(rawCoarse);
    markRidePoolPerf('gps-fix');
    saveCachedGpsPosition(coarsePos);
    onCoarseFix?.(coarsePos);
  } catch {
    // Coarse fix timed out; continue directly to fine fix below
  }

  try {
    const rawFine = await readSingleGpsFix({
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 0,
    });
    const finePos = toNormalizedPos(rawFine);
    markRidePoolPerf('gps-fix');
    saveCachedGpsPosition(finePos);

    if (!coarsePos) {
      onCoarseFix?.(finePos);
      return finePos;
    }

    const coarseAcc = coarsePos.accuracy ?? Infinity;
    const fineAcc = finePos.accuracy ?? Infinity;
    const movedMeters =
      haversineKm([coarsePos.lat, coarsePos.lng], [finePos.lat, finePos.lng]) * 1000;
    if (fineAcc < coarseAcc || movedMeters >= 8) {
      onRefinedFix?.(finePos);
    }
    return finePos;
  } catch (err) {
    if (coarsePos) return coarsePos;
    const msg = err?.message || '';
    if (/denied|permission/i.test(msg)) {
      throw new Error('Location permission denied. Allow GPS access and retry.');
    }
    if (/timeout/i.test(msg)) {
      throw new Error('GPS timed out. Move to an open area and retry.');
    }
    throw new Error('Unable to acquire GPS fix. Check location settings.');
  }
}

/**
 * Compatibility helper returning coarse-first or high-accuracy `{ lat, lng, accuracy }`.
 */
export async function getCurrentGpsPosition() {
  await ensureGpsPermission();
  const cached = getCachedGpsPosition();
  try {
    const raw = await readSingleGpsFix({
      enableHighAccuracy: false,
      timeout: 4000,
      maximumAge: 60000,
    });
    const pos = toNormalizedPos(raw);
    markRidePoolPerf('gps-fix');
    saveCachedGpsPosition(pos);
    return pos;
  } catch {
    const rawFine = await readSingleGpsFix({
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 0,
    });
    const pos = toNormalizedPos(rawFine);
    markRidePoolPerf('gps-fix');
    saveCachedGpsPosition(pos);
    return pos;
  } finally {
    void cached;
  }
}

/**
 * Matches the nearest Ballari hub and reverse-geocodes the street/village context.
 */
export async function resolveBallariGpsContext(lat, lng, accuracy = null) {
  const { place, distanceKm } = findNearestBallariPlace(lat, lng);
  const roundedKm = Number(distanceKm.toFixed(1));
  const distanceFromBallariKm = Number(
    haversineKm([lat, lng], BALLARI_CITY_CENTER).toFixed(1)
  );
  const isOutsideBallari = distanceFromBallariKm > MAX_BALLARI_RADIUS_KM;
  const isLowAccuracy = accuracy != null && accuracy > 3000;

  let localityLabel = isOutsideBallari
    ? 'Outside Ballari Region'
    : `Near ${place.shortName}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=17`,
      { headers: { Accept: 'application/json' }, signal: controller.signal }
    );
    if (res.ok) {
      const data = await res.json();
      const addr = data?.address || {};
      const primary =
        addr.village ||
        addr.suburb ||
        addr.neighbourhood ||
        addr.road ||
        addr.town ||
        addr.city_district ||
        addr.city ||
        addr.county;
      if (primary) {
        localityLabel = primary;
      }
    }
  } catch {
    // Offline/timeout fallback keeps nearest hub label
  } finally {
    clearTimeout(timer);
  }

  const label = isOutsideBallari
    ? `${localityLabel} (${distanceFromBallariKm} km from Ballari)`
    : `My Current Location (GPS) · ${place.shortName} (${roundedKm} km)`;

  return {
    lat,
    lng,
    accuracy,
    coords: [lat, lng],
    nearestPlace: place,
    nearestDistanceKm: roundedKm,
    distanceFromBallariKm,
    isOutsideBallari,
    isLowAccuracy,
    localityLabel,
    displayLabel: label,
    sourceLabel: label,
  };
}
