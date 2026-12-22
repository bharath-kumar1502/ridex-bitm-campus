import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Capacitor } from '@capacitor/core';
import {
  Camera,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  Loader2,
  SwitchCamera,
  Video,
} from 'lucide-react';
import { Modal, Button } from './ui';
import { formatTime } from '../utils/formatters';

export default function QrScannerModal({
  isOpen,
  onClose,
  onScanSuccess,
  onVerifyScan,
  title = 'Scan Gate QR',
  subtitle = 'Point your camera at the rotating QR displayed at BITM Security Gate',
}) {
  // 'idle' | 'requesting' | 'scanning' | 'native_scanning' | 'verifying' | 'success' | 'permission_denied' | 'error'
  const [phase, setPhase] = useState('idle');
  const [errorMessage, setErrorMessage] = useState('');
  const [verifyResult, setVerifyResult] = useState(null);
  const [cameras, setCameras] = useState([]);
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [useFacingMode, setUseFacingMode] = useState('environment');
  const [restartKey, setRestartKey] = useState(0);

  const scannerRef = useRef(null);
  const inFlightRef = useRef(false);
  const lastDecodedRef = useRef({ value: '', ts: 0 });
  const verifyHandlerRef = useRef(onVerifyScan || onScanSuccess);
  verifyHandlerRef.current = onVerifyScan || onScanSuccess;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const stopActiveWebScanner = async () => {
    const inst = scannerRef.current;
    scannerRef.current = null;
    if (!inst) return;
    try {
      if (inst.isScanning) {
        await inst.stop();
      }
      inst.clear();
    } catch {
      // ignore cleanup errors
    }
  };

  const handleDecodedPayload = async (rawValue) => {
    const cleaned = String(rawValue || '').trim();
    if (!cleaned) return;

    const now = Date.now();
    if (inFlightRef.current) return;
    if (cleaned === lastDecodedRef.current.value && now - lastDecodedRef.current.ts < 3000) {
      return;
    }

    inFlightRef.current = true;
    lastDecodedRef.current = { value: cleaned, ts: now };

    await stopActiveWebScanner();
    setPhase('verifying');
    setErrorMessage('');

    try {
      const result = await verifyHandlerRef.current?.(cleaned);
      if (result && typeof result === 'object' && 'ok' in result) {
        if (result.ok) {
          setVerifyResult(result);
          setPhase('success');
        } else {
          setErrorMessage(result.message || 'Gate code expired, scan again');
          setPhase('error');
        }
      } else {
        setVerifyResult({ ok: true, message: 'Verified' });
        setPhase('success');
      }
    } catch (err) {
      setErrorMessage(err?.message || 'Gate code expired, scan again');
      setPhase('error');
    } finally {
      inFlightRef.current = false;
    }
  };

  useEffect(() => {
    if (!isOpen) {
      stopActiveWebScanner();
      inFlightRef.current = false;
      setPhase('idle');
      setErrorMessage('');
      setVerifyResult(null);
      return;
    }

    let cancelled = false;

    async function bootWebScanner() {
      setPhase('requesting');
      setErrorMessage('');

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setPhase('error');
        setErrorMessage('Camera unavailable on this device. Retry with HTTPS or native app.');
        return;
      }

      try {
        const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import('html5-qrcode');
        if (cancelled) return;

        try {
          const available = await Html5Qrcode.getCameras();
          if (!cancelled && available && available.length > 0) {
            setCameras(available);
          }
        } catch {
          // ignore enumeration errors
        }

        await new Promise((r) => setTimeout(r, 60));
        if (cancelled) return;

        const container = document.getElementById('ridex-qr-reader');
        if (!container) return;

        await stopActiveWebScanner();
        if (cancelled) return;

        const html5QrCode = new Html5Qrcode('ridex-qr-reader', {
          formatsToSupport: [Html5QrcodeSupportedFormats?.QR_CODE || 0],
          verbose: false,
        });
        scannerRef.current = html5QrCode;

        const cameraConfig = selectedCameraId
          ? { deviceId: { exact: selectedCameraId } }
          : { facingMode: useFacingMode };

        const scannerConfig = {
          fps: 15,
          qrbox: (viewfinderWidth, viewfinderHeight) => {
            const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
            const edgeSize = Math.max(160, Math.floor(minEdge * 0.72));
            return { width: edgeSize, height: edgeSize };
          },
          aspectRatio: 1.0,
          disableFlip: useFacingMode === 'environment',
        };

        const onMatch = (decodedText) => {
          if (cancelled) return;
          cancelled = true;
          handleDecodedPayload(decodedText);
        };

        try {
          await html5QrCode.start(cameraConfig, scannerConfig, onMatch, () => {});
        } catch (startErr) {
          if (useFacingMode === 'environment') {
            await html5QrCode.start({ facingMode: 'user' }, scannerConfig, onMatch, () => {});
          } else {
            throw startErr;
          }
        }

        if (!cancelled) {
          setPhase('scanning');
        }
      } catch (err) {
        if (cancelled) return;
        const name = err?.name || '';
        const msg = err?.message || String(err || '');
        if (name === 'NotAllowedError' || /permission|denied/i.test(msg)) {
          setPhase('permission_denied');
          setErrorMessage('Camera permission denied. Allow camera access to scan gate QR.');
        } else {
          setPhase('error');
          setErrorMessage(
            name === 'NotFoundError'
              ? 'No camera found on this device.'
              : 'Could not start camera. Tap Retry.'
          );
        }
      }
    }

    async function bootScanner() {
      inFlightRef.current = false;

      if (Capacitor.isNativePlatform()) {
        setPhase('requesting');
        setErrorMessage('');

        try {
          const { BarcodeScanner, BarcodeFormat } = await import(
            '@capacitor-mlkit/barcode-scanning'
          );
          if (cancelled) return;

          const currentPerm = await BarcodeScanner.checkPermissions();
          if (currentPerm?.camera !== 'granted') {
            const requested = await BarcodeScanner.requestPermissions();
            if (cancelled) return;
            if (requested?.camera !== 'granted') {
              setPhase('permission_denied');
              setErrorMessage('Camera permission denied. Allow camera access to scan gate QR.');
              return;
            }
          }

          try {
            const mod = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable();
            if (!mod?.available) {
              await BarcodeScanner.installGoogleBarcodeScannerModule();
            }
          } catch {
            // Fall through and try native scan directly or fall back to web camera
          }

          if (cancelled) return;
          setPhase('native_scanning');

          const res = await BarcodeScanner.scan({
            formats: [BarcodeFormat.QrCode],
          });
          if (cancelled) return;

          const decoded = res?.barcodes?.[0]?.rawValue;
          if (!decoded) {
            onCloseRef.current?.();
            return;
          }
          await handleDecodedPayload(decoded);
          return;
        } catch (err) {
          if (cancelled) return;
          const msg = err?.message || String(err || '');
          if (/cancel/i.test(msg)) {
            onCloseRef.current?.();
            return;
          }
          if (/permission|denied/i.test(msg)) {
            setPhase('permission_denied');
            setErrorMessage('Camera permission denied. Allow camera access to scan gate QR.');
            return;
          }
          // Fall back to WebView live camera if ML Kit GMS module isn't supported on device
        }
      }

      await bootWebScanner();
    }

    bootScanner();

    return () => {
      cancelled = true;
      stopActiveWebScanner();
    };
  }, [isOpen, selectedCameraId, useFacingMode, restartKey]);

  const handleRetry = () => {
    inFlightRef.current = false;
    setVerifyResult(null);
    setErrorMessage('');
    setRestartKey((k) => k + 1);
  };

  const toggleCameraFacing = () => {
    setSelectedCameraId('');
    setUseFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
    setRestartKey((k) => k + 1);
  };

  if (!isOpen) return null;

  // Full-screen confirmation after verified gate scan
  if (phase === 'success' && verifyResult && typeof document !== 'undefined') {
    return createPortal(
      <div className="fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-canvas px-6 text-center pt-safe pb-safe">
        <div className="w-full max-w-sm space-y-5 rounded-card border border-subtle bg-surface p-6">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-status-success-tint text-status-success-fg">
            <CheckCircle2 className="h-8 w-8" strokeWidth={1.75} />
          </div>
          <div>
            <h2 className="text-[20px] font-semibold text-ink-primary">
              {verifyResult.outcome === 'RETURN_VERIFIED'
                ? 'Campus Return Verified'
                : 'Gate Exit Verified'}
            </h2>
            <p className="mt-1 text-[13px] text-ink-secondary">{verifyResult.message}</p>
          </div>
          <dl className="divide-y divide-divider border-y border-divider text-left text-[13px]">
            {verifyResult.pass?.id && (
              <div className="flex items-center justify-between gap-2 py-2.5">
                <dt className="text-ink-secondary">Pass ID</dt>
                <dd className="select-text font-mono font-medium text-ink-primary tabular-nums">
                  {verifyResult.pass.id}
                </dd>
              </div>
            )}
            {verifyResult.timestamp && (
              <div className="flex items-center justify-between gap-2 py-2.5">
                <dt className="text-ink-secondary">Time</dt>
                <dd className="font-mono font-medium text-ink-primary tabular-nums">
                  {formatTime(verifyResult.timestamp)}
                </dd>
              </div>
            )}
          </dl>
          <Button variant="primary" size="cta" fullWidth onClick={onClose}>
            Done
          </Button>
        </div>
      </div>,
      document.body
    );
  }

  return (
    <Modal open={isOpen} onClose={onClose} title={title} subtitle={subtitle}>
      <div className="space-y-4">
        {!Capacitor.isNativePlatform() && (phase === 'scanning' || phase === 'requesting') && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button variant="secondary" size="sm" onClick={toggleCameraFacing}>
              <SwitchCamera className="h-4 w-4" strokeWidth={1.75} />
              Flip ({useFacingMode === 'environment' ? 'Rear' : 'Front'})
            </Button>

            {cameras.length > 1 && (
              <div className="flex min-w-[160px] flex-1 items-center gap-1.5">
                <Video className="h-4 w-4 shrink-0 text-ink-secondary" strokeWidth={1.75} />
                <select
                  value={selectedCameraId}
                  onChange={(e) => {
                    setSelectedCameraId(e.target.value);
                    setRestartKey((k) => k + 1);
                  }}
                  aria-label="Select camera"
                  className="min-h-[44px] lg:min-h-[36px] w-full truncate rounded-lg border border-subtle bg-canvas px-2.5 text-[13px] text-ink-primary outline-none"
                >
                  <option value="" className="bg-surface text-ink-primary">
                    Auto Select
                  </option>
                  {cameras.map((cam, idx) => (
                    <option key={cam.id} value={cam.id} className="bg-surface text-ink-primary">
                      {cam.label || `Camera ${idx + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        <div className="relative min-h-[260px] overflow-hidden rounded-lg border border-subtle bg-canvas">
          <div id="ridex-qr-reader" className="min-h-[260px] w-full" />

          {(phase === 'requesting' || phase === 'native_scanning') && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-canvas p-6 text-center">
              <Camera className="h-7 w-7 text-accent" strokeWidth={1.75} />
              <p className="mt-3 text-[14px] font-semibold text-ink-primary">
                {phase === 'native_scanning' ? 'Scanner Active' : 'Opening Camera'}
              </p>
              <p className="mt-1 text-[12px] text-ink-secondary">
                Point camera at the live QR at BITM Security Gate.
              </p>
            </div>
          )}

          {phase === 'verifying' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-canvas p-6 text-center">
              <Loader2 className="h-7 w-7 animate-spin text-accent" strokeWidth={1.75} />
              <p className="mt-3 text-[14px] font-semibold text-ink-primary">Verifying at Gate</p>
              <p className="mt-1 text-[12px] text-ink-secondary">
                Checking signature, server time, and gate location.
              </p>
            </div>
          )}

          {(phase === 'permission_denied' || phase === 'error') && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-canvas p-6 text-center">
              <AlertCircle className="h-7 w-7 text-status-danger-fg" strokeWidth={1.75} />
              <p className="mt-3 text-[14px] font-semibold text-ink-primary">
                {phase === 'permission_denied' ? 'Camera Permission Required' : 'Scan Failed'}
              </p>
              <p className="mt-1 max-w-xs text-[13px] text-ink-secondary">{errorMessage}</p>
              <Button variant="primary" size="sm" className="mt-4" onClick={handleRetry}>
                <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
                Retry
              </Button>
            </div>
          )}
        </div>

        {phase === 'scanning' && (
          <p className="text-center text-[12px] text-ink-secondary">
            Hold steady at the BITM Security Gate QR screen.
          </p>
        )}
      </div>
    </Modal>
  );
}
