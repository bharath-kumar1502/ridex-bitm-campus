import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  Settings,
  ShieldAlert,
} from 'lucide-react';
import { Modal, Button, StatusBadge } from './ui';
import {
  canRequestApkInstall,
  checkForAppUpdate,
  cleanupApkCacheOnLaunch,
  downloadAndApplyOtaUpdate,
  downloadAndPrepareApk,
  getCachedApkProgress,
  launchCachedApkInstaller,
  openApkDownload,
  openApkInstallSettings,
  subscribeManualUpdateResult,
} from '../lib/updater';

function formatMb(bytes) {
  if (!bytes || bytes <= 0) return '0.0';
  return (bytes / (1024 * 1024)).toFixed(1);
}

function formatSpeed(bps) {
  if (!bps || bps <= 0) return 'Starting...';
  if (bps >= 1024 * 1024) {
    return `${(bps / (1024 * 1024)).toFixed(1)} MB/s`;
  }
  return `${Math.max(1, Math.round(bps / 1024))} KB/s`;
}

/**
 * In-app OTA & Native APK update modal using RIDEX's existing Modal/Button primitives.
 * Skips all update listeners/checks cleanly on web.
 */
export default function UpdatePrompt() {
  const [promptState, setPromptState] = useState(null); // { mode: 'ota' | 'apk', release, current }
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [apkStats, setApkStats] = useState({
    loadedBytes: 0,
    totalBytes: 0,
    speedBps: 0,
    resumed: false,
  });
  const [apkFailCount, setApkFailCount] = useState(0);
  const [apkReady, setApkReady] = useState(false);
  const [permissionRequired, setPermissionRequired] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const permissionPendingRef = useRef(false);
  const apkReadyRef = useRef(false);

  const applyReleaseResult = async (res) => {
    if (res?.status === 'apk-required') {
      setErrorMsg('');
      setApkFailCount(0);
      setPermissionRequired(false);
      permissionPendingRef.current = false;

      const cached = await getCachedApkProgress(res.release);
      const alreadyDone =
        cached.totalBytes > 0 && cached.existingBytes === cached.totalBytes;
      const pct =
        cached.totalBytes > 0
          ? Math.min(100, Math.round((cached.existingBytes / cached.totalBytes) * 100))
          : 0;

      setProgress(pct);
      setApkStats({
        loadedBytes: cached.existingBytes,
        totalBytes: cached.totalBytes,
        speedBps: 0,
        resumed: cached.existingBytes > 0,
      });
      setApkReady(alreadyDone);
      apkReadyRef.current = alreadyDone;
      setPromptState({ mode: 'apk', release: res.release, current: res.current });
    } else if (res?.status === 'ota-available') {
      setErrorMsg('');
      setProgress(0);
      setApkReady(false);
      apkReadyRef.current = false;
      setPromptState({ mode: 'ota', release: res.release, current: res.current });
    }
  };

  useEffect(() => {
    const unsubManual = subscribeManualUpdateResult((res) => {
      applyReleaseResult(res);
    });

    if (!Capacitor.isNativePlatform()) {
      return () => {
        unsubManual();
      };
    }

    let cancelled = false;
    let resumeHandle = null;

    const init = async () => {
      await cleanupApkCacheOnLaunch();
      if (cancelled) return;
      const res = await checkForAppUpdate({ manual: false });
      if (!cancelled) {
        await applyReleaseResult(res);
      }
    };

    init();

    CapApp.addListener('resume', async () => {
      if (permissionPendingRef.current) {
        const allowed = await canRequestApkInstall();
        if (allowed && !cancelled) {
          permissionPendingRef.current = false;
          setPermissionRequired(false);
          if (apkReadyRef.current) {
            try {
              await launchCachedApkInstaller();
              return;
            } catch (err) {
              setErrorMsg(err?.message || 'Could not start Android installer.');
              return;
            }
          }
        }
      }

      const res = await checkForAppUpdate({ manual: false });
      if (!cancelled) {
        await applyReleaseResult(res);
      }
    })
      .then((handle) => {
        if (cancelled) {
          handle?.remove?.();
        } else {
          resumeHandle = handle;
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      unsubManual();
      resumeHandle?.remove?.();
    };
  }, []);

  if (!promptState) return null;

  const { mode, release, current } = promptState;
  const isApk = mode === 'apk';
  const isForced = isApk || Boolean(release?.force);
  const canDismiss = !isForced && !downloading;

  const handleClose = () => {
    if (!canDismiss) return;
    setPromptState(null);
    setErrorMsg('');
    setProgress(0);
  };

  const handleOtaInstall = async () => {
    if (downloading) return;
    setDownloading(true);
    setProgress(0);
    setErrorMsg('');
    try {
      await downloadAndApplyOtaUpdate(release, (pct) => {
        setProgress(pct);
      });
    } catch (err) {
      setErrorMsg(err?.message || 'Update download failed. Check your connection.');
      setDownloading(false);
    }
  };

  const handleApkDownloadAndInstall = async () => {
    if (downloading) return;
    if (!release?.apk_url) {
      setErrorMsg('APK download link is not available yet.');
      return;
    }

    setErrorMsg('');
    setDownloading(true);
    setPermissionRequired(false);

    try {
      const prepared = await downloadAndPrepareApk(release, (info) => {
        setProgress(info.percent);
        setApkStats({
          loadedBytes: info.loadedBytes,
          totalBytes: info.totalBytes,
          speedBps: info.speedBps,
          resumed: info.resumed,
        });
      });

      setApkReady(true);
      apkReadyRef.current = true;
      setDownloading(false);

      if (!prepared.permissionGranted) {
        setPermissionRequired(true);
        permissionPendingRef.current = true;
        return;
      }

      const installRes = await launchCachedApkInstaller();
      if (installRes?.status === 'permission-required') {
        setPermissionRequired(true);
        permissionPendingRef.current = true;
      }
    } catch (err) {
      setDownloading(false);
      setApkReady(false);
      apkReadyRef.current = false;
      setApkFailCount((c) => c + 1);
      setErrorMsg(
        err?.message || 'Download interrupted. Tap Retry to resume.'
      );
      const partial = await getCachedApkProgress(release);
      if (partial.totalBytes > 0) {
        setApkStats({
          loadedBytes: partial.existingBytes,
          totalBytes: partial.totalBytes,
          speedBps: 0,
          resumed: partial.existingBytes > 0,
        });
        setProgress(
          Math.min(100, Math.round((partial.existingBytes / partial.totalBytes) * 100))
        );
      }
    }
  };

  const handleOpenSettings = async () => {
    setErrorMsg('');
    permissionPendingRef.current = true;
    try {
      await openApkInstallSettings();
    } catch (err) {
      setErrorMsg(err?.message || 'Could not open Android install settings.');
    }
  };

  const handleBrowserFallback = async () => {
    if (!release?.apk_url) return;
    try {
      await openApkDownload(release.apk_url);
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to open browser.');
    }
  };

  const handleCopyLink = async () => {
    if (!release?.apk_url) return;
    try {
      await navigator.clipboard.writeText(release.apk_url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setErrorMsg('Could not copy link to clipboard.');
    }
  };

  const showProgressBar =
    downloading || (isApk && apkStats.loadedBytes > 0 && apkStats.totalBytes > 0);
  const showFallback = isApk && apkFailCount >= 2;

  return (
    <Modal
      open={Boolean(promptState)}
      onClose={handleClose}
      dismissible={canDismiss}
      title={isApk ? 'App update required' : 'New update available. Please update.'}
      subtitle={
        isApk
          ? 'Download and install the latest RIDEX Android build.'
          : 'Install the latest RIDEX update over the air.'
      }
      footer={
        <div className="flex flex-col gap-2">
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            {!isForced && (
              <Button
                variant="ghost"
                size="md"
                onClick={handleClose}
                disabled={downloading}
              >
                Later
              </Button>
            )}

            {isApk ? (
              permissionRequired ? (
                <Button variant="primary" size="md" onClick={handleOpenSettings}>
                  <Settings className="h-4 w-4" strokeWidth={1.75} />
                  Open install settings
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="md"
                  onClick={handleApkDownloadAndInstall}
                  disabled={downloading}
                >
                  {errorMsg ? (
                    <RefreshCw className="h-4 w-4" strokeWidth={1.75} />
                  ) : (
                    <Download className="h-4 w-4" strokeWidth={1.75} />
                  )}
                  {downloading
                    ? `Downloading (${progress}%)`
                    : apkReady
                      ? 'Install update'
                      : errorMsg
                        ? apkStats.loadedBytes > 0
                          ? 'Resume download'
                          : 'Retry'
                        : apkStats.loadedBytes > 0
                          ? 'Resume & install'
                          : 'Download & install'}
                </Button>
              )
            ) : (
              <Button
                variant="primary"
                size="md"
                onClick={handleOtaInstall}
                disabled={downloading}
              >
                {errorMsg ? (
                  <RefreshCw className="h-4 w-4" strokeWidth={1.75} />
                ) : (
                  <Download className="h-4 w-4" strokeWidth={1.75} />
                )}
                {downloading
                  ? `Downloading (${progress}%)`
                  : errorMsg
                    ? 'Retry'
                    : 'Update now'}
              </Button>
            )}
          </div>

          {showFallback && (
            <div className="flex items-center justify-end gap-2 pt-1">
              <Button variant="ghost" size="sm" onClick={handleCopyLink}>
                {copiedLink ? (
                  <Check className="h-3.5 w-3.5 text-status-success-fg" strokeWidth={1.75} />
                ) : (
                  <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
                {copiedLink ? 'Copied' : 'Copy link'}
              </Button>
              <Button variant="secondary" size="sm" onClick={handleBrowserFallback}>
                <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
                Open in browser
              </Button>
            </div>
          )}
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-raised px-3.5 py-2.5">
          <div className="min-w-0">
            <p className="text-[12px] text-ink-secondary">
              {isApk ? 'Required native build' : 'Target release'}
            </p>
            <p className="font-mono text-[13px] font-medium text-ink-primary tabular-nums">
              {isApk
                ? `v${release.version_name} (build ${release.min_native_version_code})`
                : `v${current?.webVersion || '1.0.0'} -> v${release.version_name}`}
            </p>
          </div>
          <StatusBadge
            label={isForced ? 'Required' : 'Available'}
            tone={isApk ? 'danger' : isForced ? 'warning' : 'accent'}
            dot={false}
          />
        </div>

        {release?.notes && (
          <div className="space-y-1">
            <p className="text-[12px] font-medium text-ink-secondary">Release notes</p>
            <p className="line-clamp-4 text-[13px] leading-5 text-ink-primary">
              {release.notes}
            </p>
          </div>
        )}

        {showProgressBar && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[12px] text-ink-secondary">
              <span>
                {isApk
                  ? downloading
                    ? apkStats.resumed
                      ? 'Resuming APK'
                      : 'Downloading APK'
                    : apkReady
                      ? 'Verified & ready to install'
                      : 'Download paused'
                  : 'Downloading bundle'}
              </span>
              <span className="font-mono tabular-nums">
                {isApk && apkStats.totalBytes > 0
                  ? `${formatMb(apkStats.loadedBytes)} / ${formatMb(apkStats.totalBytes)} MB${
                      downloading ? ` • ${formatSpeed(apkStats.speedBps)}` : ''
                    }`
                  : `${progress}%`}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-raised">
              <div
                className="h-full bg-accent transition-[width] duration-150"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}

        {permissionRequired && (
          <div className="flex items-start gap-2 rounded-control bg-status-warning-tint px-3 py-2.5 text-[12px] font-medium text-status-warning-fg">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span>
              Allow RIDEX to install unknown apps in Android settings to finish updating.
            </span>
          </div>
        )}

        {errorMsg && (
          <p className="rounded-badge bg-status-danger-tint px-3 py-2 text-[12px] font-medium text-status-danger-fg">
            {errorMsg}
          </p>
        )}
      </div>
    </Modal>
  );
}
