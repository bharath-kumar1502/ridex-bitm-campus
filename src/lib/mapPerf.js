/**
 * Lightweight Ride Pool map performance telemetry.
 * Logs deltas only in development (`import.meta.env.DEV`).
 */
export function markRidePoolPerf(markName) {
  if (typeof performance === 'undefined' || typeof performance.mark !== 'function') {
    return;
  }
  try {
    performance.mark(markName);
  } catch {
    // ignore
  }
}

export function measureRidePoolDelta(measureName, startMark, endMark) {
  if (typeof performance === 'undefined' || typeof performance.measure !== 'function') {
    return null;
  }
  try {
    const startEntries = performance.getEntriesByName(startMark, 'mark');
    const endEntries = performance.getEntriesByName(endMark, 'mark');
    if (startEntries.length === 0 || endEntries.length === 0) return null;

    const entry = performance.measure(measureName, startMark, endMark);
    const ms = Number(entry.duration.toFixed(1));

    if (import.meta.env.DEV && typeof window !== 'undefined') {
      window.__RIDEX_MAP_PERF__ = window.__RIDEX_MAP_PERF__ || {};
      window.__RIDEX_MAP_PERF__[measureName] = ms;
      // eslint-disable-next-line no-console
      console.info(`[RIDEX MapPerf] ${measureName}: ${ms} ms`);
    }
    return ms;
  } catch {
    return null;
  }
}
