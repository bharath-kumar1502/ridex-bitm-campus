import { Capacitor, registerPlugin } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { supabase, isSupabaseConfigured } from './supabaseClient';

const ApkInstaller = registerPlugin('ApkInstaller');

const THROTTLE_MS = 15 * 60 * 1000;
const APK_CACHE_FILE = 'ridex-update.apk';
const APK_PART_FILE = 'ridex-update.part';
const APK_META_KEY = 'ridex_apk_download_meta';

let lastAutoCheckAt = 0;

export const BUILTIN_APP_VERSION =
  typeof APP_VERSION !== 'undefined' ? APP_VERSION : '1.0.0';

export function compareSemver(a, b) {
  const pa = String(a || '0.0.0')
    .replace(/^v/i, '')
    .split('-')[0]
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0')
    .replace(/^v/i, '')
    .split('-')[0]
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i += 1) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va !== vb) return va - vb;
  }
  return 0;
}

export function notifyAppReadyOnNative() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    CapacitorUpdater.notifyAppReady().catch(() => {});
  } catch {
    // Never block app startup
  }
}

export async function getCurrentVersionInfo() {
  if (!Capacitor.isNativePlatform()) {
    return {
      isNative: false,
      webVersion: BUILTIN_APP_VERSION,
      buildNumber: 0,
      nativeVersionName: BUILTIN_APP_VERSION,
    };
  }

  let webVersion = BUILTIN_APP_VERSION;
  let buildNumber = 1;
  let nativeVersionName = BUILTIN_APP_VERSION;

  try {
    const currentRes = await CapacitorUpdater.current();
    const bundleVer = currentRes?.bundle?.version;
    const bundleId = currentRes?.bundle?.id;
    if (bundleVer && bundleVer !== 'builtin' && bundleId !== 'builtin') {
      webVersion = bundleVer;
    }
  } catch {
    // Fallback to BUILTIN_APP_VERSION
  }

  try {
    const appInfo = await CapApp.getInfo();
    const parsedBuild = Number.parseInt(appInfo?.build, 10);
    if (Number.isFinite(parsedBuild) && parsedBuild > 0) {
      buildNumber = parsedBuild;
    }
    if (appInfo?.version) {
      nativeVersionName = appInfo.version;
    }
  } catch {
    // Fallback to build 1
  }

  return {
    isNative: true,
    webVersion,
    buildNumber,
    nativeVersionName,
  };
}

function readApkMeta() {
  try {
    const raw = localStorage.getItem(APK_META_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeApkMeta(meta) {
  try {
    localStorage.setItem(APK_META_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors
  }
}

function clearApkMeta() {
  try {
    localStorage.removeItem(APK_META_KEY);
  } catch {
    // Ignore
  }
}

async function safeStatCache(fileName) {
  try {
    const stat = await Filesystem.stat({
      path: fileName,
      directory: Directory.Cache,
    });
    return Number(stat?.size || 0);
  } catch {
    return 0;
  }
}

async function safeDeleteCache(fileName) {
  try {
    await Filesystem.deleteFile({
      path: fileName,
      directory: Directory.Cache,
    });
  } catch {
    // Ignore missing files
  }
}

export async function clearCachedApkFiles() {
  await safeDeleteCache(APK_CACHE_FILE);
  await safeDeleteCache(APK_PART_FILE);
  clearApkMeta();
}

/**
 * Deletes cached APK files on launch after installation completes (build updated),
 * after the Android package installer was previously launched, or if stale (>24h).
 */
export async function cleanupApkCacheOnLaunch() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const [current, mainSize, partSize] = await Promise.all([
      getCurrentVersionInfo(),
      safeStatCache(APK_CACHE_FILE),
      safeStatCache(APK_PART_FILE),
    ]);
    if (mainSize === 0 && partSize === 0) return;

    const meta = readApkMeta();
    const ageMs = meta?.updatedAt ? Date.now() - Number(meta.updatedAt) : Infinity;
    const installedNewBuild =
      meta?.buildNumber && current.buildNumber >= Number(meta.buildNumber);
    const shouldDelete =
      !meta ||
      installedNewBuild ||
      Boolean(meta.launchedInstallerAt) ||
      ageMs > 24 * 60 * 60 * 1000;

    if (shouldDelete) {
      await clearCachedApkFiles();
    }
  } catch {
    // Never break launch
  }
}

export async function getCachedApkProgress(release) {
  if (!Capacitor.isNativePlatform() || !release?.apk_url) {
    return { existingBytes: 0, totalBytes: 0 };
  }
  const meta = readApkMeta();
  if (!meta || meta.url !== release.apk_url) {
    return { existingBytes: 0, totalBytes: 0 };
  }
  const [mainSize, partSize] = await Promise.all([
    safeStatCache(APK_CACHE_FILE),
    safeStatCache(APK_PART_FILE),
  ]);
  return {
    existingBytes: mainSize + partSize,
    totalBytes: Number(meta.contentLength || 0),
  };
}

async function probeRemoteApk(apkUrl) {
  if (Capacitor.getPlatform() === 'android') {
    try {
      const info = await ApkInstaller.probeUrl({ url: apkUrl });
      return {
        status: Number(info?.status || 0),
        contentLength: Number(info?.contentLength || 0),
        acceptRanges: String(info?.acceptRanges || ''),
      };
    } catch {
      // Fallback to fetch HEAD
    }
  }
  const res = await fetch(apkUrl, { method: 'HEAD', cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Server returned HTTP ${res.status} for APK`);
  }
  return {
    status: res.status,
    contentLength: Number(res.headers.get('content-length') || 0),
    acceptRanges: String(res.headers.get('accept-ranges') || ''),
  };
}

export async function canRequestApkInstall() {
  if (Capacitor.getPlatform() !== 'android') return true;
  try {
    const res = await ApkInstaller.canRequestPackageInstalls();
    return Boolean(res?.allowed);
  } catch {
    return false;
  }
}

export async function openApkInstallSettings() {
  if (Capacitor.getPlatform() !== 'android') return;
  await ApkInstaller.openInstallPermissionSettings();
}

export async function launchCachedApkInstaller() {
  if (Capacitor.getPlatform() !== 'android') {
    throw new Error('In-app APK installation is only supported on Android.');
  }
  const res = await ApkInstaller.installApk({ fileName: APK_CACHE_FILE });
  if (res?.status === 'launched') {
    const meta = readApkMeta() || {};
    writeApkMeta({ ...meta, launchedInstallerAt: Date.now() });
  }
  return res;
}

/**
 * Downloads the release APK into Android cache using Filesystem.downloadFile,
 * supports byte-range resume after a dropped connection, verifies exact size
 * against Content-Length, and checks unknown-app install permission.
 */
export async function downloadAndPrepareApk(release, onProgress) {
  const apkUrl = release?.apk_url;
  if (!apkUrl) {
    throw new Error('APK download link is not available.');
  }

  const remoteInfo = await probeRemoteApk(apkUrl);
  const expectedLength = Number(remoteInfo.contentLength || 0);
  if (!Number.isFinite(expectedLength) || expectedLength <= 0) {
    throw new Error('Could not determine APK file size from server.');
  }

  const prevMeta = readApkMeta();
  if (
    prevMeta &&
    (prevMeta.url !== apkUrl || Number(prevMeta.contentLength) !== expectedLength)
  ) {
    await clearCachedApkFiles();
  }

  // Fold any interrupted .part bytes into the main cache file before resuming
  const pendingPart = await safeStatCache(APK_PART_FILE);
  if (pendingPart > 0) {
    await ApkInstaller.appendCacheFile({
      sourceName: APK_PART_FILE,
      destName: APK_CACHE_FILE,
    });
  }

  let existingBytes = await safeStatCache(APK_CACHE_FILE);
  if (existingBytes > expectedLength) {
    await clearCachedApkFiles();
    existingBytes = 0;
  }

  writeApkMeta({
    url: apkUrl,
    contentLength: expectedLength,
    buildNumber: Number(release?.min_native_version_code || 0),
    updatedAt: Date.now(),
  });

  const emitProgress = (loaded, speedBps = 0, resumed = false) => {
    const clamped = Math.min(expectedLength, Math.max(0, loaded));
    const percent = Math.min(100, Math.round((clamped / expectedLength) * 100));
    onProgress?.({
      loadedBytes: clamped,
      totalBytes: expectedLength,
      percent,
      speedBps,
      resumed,
    });
  };

  if (existingBytes === expectedLength) {
    emitProgress(expectedLength, 0, true);
    const allowed = await canRequestApkInstall();
    return {
      fileName: APK_CACHE_FILE,
      totalBytes: expectedLength,
      permissionGranted: allowed,
    };
  }

  const supportsRanges = /bytes/i.test(remoteInfo.acceptRanges || '');
  const canResume = existingBytes > 0 && supportsRanges;
  if (existingBytes > 0 && !canResume) {
    await safeDeleteCache(APK_CACHE_FILE);
    existingBytes = 0;
  }

  emitProgress(existingBytes, 0, canResume);

  const downloadTarget = canResume ? APK_PART_FILE : APK_CACHE_FILE;
  let listenerHandle = null;
  let lastSampleAt = Date.now();
  let lastSampleBytes = 0;
  let smoothedSpeed = 0;

  try {
    listenerHandle = await Filesystem.addListener('progress', (evt) => {
      if (evt?.url && evt.url !== apkUrl) return;
      const chunkBytes = Number(evt?.bytes || 0);
      const chunkTotal = Number(evt?.contentLength || 0);
      const serverIgnoredRange =
        canResume && chunkTotal >= expectedLength;
      const totalLoaded = serverIgnoredRange
        ? chunkBytes
        : existingBytes + chunkBytes;

      const now = Date.now();
      const dtSec = (now - lastSampleAt) / 1000;
      if (dtSec >= 0.25 && chunkBytes >= lastSampleBytes) {
        const instantSpeed = (chunkBytes - lastSampleBytes) / dtSec;
        smoothedSpeed =
          smoothedSpeed > 0
            ? smoothedSpeed * 0.65 + instantSpeed * 0.35
            : instantSpeed;
        lastSampleAt = now;
        lastSampleBytes = chunkBytes;
      }

      emitProgress(totalLoaded, smoothedSpeed, canResume);
    });

    await Filesystem.downloadFile({
      url: apkUrl,
      path: downloadTarget,
      directory: Directory.Cache,
      progress: true,
      headers: canResume ? { Range: `bytes=${existingBytes}-` } : undefined,
    });
  } catch (err) {
    // Preserve partial bytes cleanly so the next Retry resumes instead of restarting at 0
    if (downloadTarget === APK_PART_FILE) {
      const partAfterDrop = await safeStatCache(APK_PART_FILE);
      if (partAfterDrop > 0) {
        try {
          await ApkInstaller.appendCacheFile({
            sourceName: APK_PART_FILE,
            destName: APK_CACHE_FILE,
          });
        } catch {
          // Ignore merge error on drop
        }
      }
    }
    throw err;
  } finally {
    if (listenerHandle && typeof listenerHandle.remove === 'function') {
      try {
        await listenerHandle.remove();
      } catch {
        // Ignore cleanup errors
      }
    }
  }

  if (downloadTarget === APK_PART_FILE) {
    const partSize = await safeStatCache(APK_PART_FILE);
    if (partSize === expectedLength) {
      await safeDeleteCache(APK_CACHE_FILE);
      await Filesystem.rename({
        from: APK_PART_FILE,
        to: APK_CACHE_FILE,
        directory: Directory.Cache,
      });
    } else if (partSize > 0) {
      await ApkInstaller.appendCacheFile({
        sourceName: APK_PART_FILE,
        destName: APK_CACHE_FILE,
      });
    }
  }

  const finalBytes = await safeStatCache(APK_CACHE_FILE);
  if (finalBytes !== expectedLength) {
    await clearCachedApkFiles();
    throw new Error(
      `APK size verification failed (${finalBytes} of ${expectedLength} bytes). Please retry.`
    );
  }

  emitProgress(expectedLength, smoothedSpeed, canResume);
  const allowed = await canRequestApkInstall();
  return {
    fileName: APK_CACHE_FILE,
    totalBytes: finalBytes,
    permissionGranted: allowed,
  };
}

export async function checkForAppUpdate({ manual = false } = {}) {
  if (!Capacitor.isNativePlatform()) {
    const current = await getCurrentVersionInfo();
    return { status: 'web-skipped', current };
  }

  const now = Date.now();
  if (!manual && now - lastAutoCheckAt < THROTTLE_MS) {
    return { status: 'throttled' };
  }

  if (
    (typeof navigator !== 'undefined' && navigator.onLine === false) ||
    !isSupabaseConfigured ||
    !supabase
  ) {
    return { status: 'offline' };
  }

  if (!manual) {
    lastAutoCheckAt = now;
  }

  try {
    const { data, error } = await supabase
      .from('app_releases')
      .select(
        'id, version_name, bundle_url, apk_url, min_native_version_code, force, notes, checksum, created_at'
      )
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !data) {
      return {
        status: manual ? 'error' : 'silent',
        error: error?.message || 'No release metadata available',
      };
    }

    const current = await getCurrentVersionInfo();
    const minNativeCode = Number(data.min_native_version_code || 0);

    if (minNativeCode > current.buildNumber) {
      return {
        status: 'apk-required',
        release: data,
        current,
      };
    }

    if (
      data.bundle_url &&
      compareSemver(data.version_name, current.webVersion) > 0
    ) {
      return {
        status: 'ota-available',
        release: data,
        current,
      };
    }

    return {
      status: 'up-to-date',
      release: data,
      current,
    };
  } catch (err) {
    return {
      status: manual ? 'error' : 'silent',
      error: err?.message || 'Unable to check updates',
    };
  }
}

async function computeUrlSha256Hex(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Bundle fetch failed (HTTP ${res.status})`);
  }
  const buffer = await res.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function downloadAndApplyOtaUpdate(release, onProgress) {
  if (!Capacitor.isNativePlatform()) return;
  let listenerHandle = null;
  try {
    listenerHandle = await CapacitorUpdater.addListener('download', (evt) => {
      const pct = Math.max(0, Math.min(100, Math.round(Number(evt?.percent ?? 0))));
      onProgress?.(pct);
    });

    const checksum =
      (release?.checksum && String(release.checksum).trim()) ||
      (await computeUrlSha256Hex(release.bundle_url));

    const bundle = await CapacitorUpdater.download({
      url: release.bundle_url,
      version: release.version_name,
      checksum,
    });

    onProgress?.(100);
    await CapacitorUpdater.set(bundle);
  } finally {
    if (listenerHandle && typeof listenerHandle.remove === 'function') {
      try {
        await listenerHandle.remove();
      } catch {
        // ignore listener cleanup errors
      }
    }
  }
}

export async function openApkDownload(apkUrl) {
  if (!apkUrl) return;
  if (Capacitor.isNativePlatform()) {
    await Browser.open({ url: apkUrl });
  } else {
    window.open(apkUrl, '_blank', 'noopener,noreferrer');
  }
}

const manualListeners = new Set();

export function subscribeManualUpdateResult(listener) {
  manualListeners.add(listener);
  return () => manualListeners.delete(listener);
}

export async function requestManualUpdateCheck() {
  const result = await checkForAppUpdate({ manual: true });
  for (const listener of manualListeners) {
    listener(result);
  }
  return result;
}
