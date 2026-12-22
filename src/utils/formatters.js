export function getTodayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getYesterdayISO() {
  const dt = new Date(Date.now() - 86400000);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTomorrowISO() {
  const dt = new Date(Date.now() + 86400000);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatTime(isoString) {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatTime24To12(timeStr) {
  if (!timeStr) return '—';
  if (timeStr === 'Not Returning Today') return 'Not Returning Today';
  if (timeStr.includes('AM') || timeStr.includes('PM')) return timeStr;
  const [hStr, mStr] = timeStr.split(':');
  const h = parseInt(hStr, 10);
  if (Number.isNaN(h)) return timeStr;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(hour12).padStart(2, '0')}:${mStr || '00'} ${suffix}`;
}

// BITM Campus Gate Pass Window: strictly 9:00 AM to 4:00 PM (09:00 <= now < 16:00)
export function getGatePassWindowStatus(now = new Date()) {
  const hour = now.getHours();
  const minute = now.getMinutes();
  const totalMins = hour * 60 + minute;
  const startMins = 9 * 60; // 9:00 AM
  const endMins = 16 * 60; // 4:00 PM

  if (totalMins >= startMins && totalMins < endMins) {
    return {
      allowed: true,
      phase: 'OPEN',
      title: 'Gate Pass Window Active (9:00 AM – 4:00 PM)',
      message: 'Exit passes are required during college hours (9:00 AM – 4:00 PM).',
    };
  }
  if (totalMins >= endMins) {
    return {
      allowed: false,
      phase: 'AFTER_HOURS',
      title: 'After 4:00 PM — No Exit Pass Required',
      message:
        'Regular college hours have ended (4:00 PM). Students heading home do not need a gate pass.',
    };
  }
  return {
    allowed: false,
    phase: 'BEFORE_HOURS',
    title: 'Gate Pass Window Opens at 9:00 AM',
    message:
      'Digital checkout passes can only be generated during college hours (9:00 AM – 4:00 PM).',
  };
}

export function formatDateShort(dateStr) {
  if (!dateStr) return '—';
  const today = getTodayISO();
  const tomorrow = getTomorrowISO();
  const yesterday = getYesterdayISO();
  const datePart = dateStr.slice(0, 10);
  if (datePart === today) return 'Today';
  if (datePart === tomorrow) return 'Tomorrow';
  if (datePart === yesterday) return 'Yesterday';
  const d = new Date(datePart + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

export function formatDateTime(isoString) {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return `${formatDateShort(isoString)}, ${formatTime(isoString)}`;
}

export function formatRelativeTime(isoString) {
  if (!isoString) return 'Just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoString).getTime()) / 1000));
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin === 1) return '1 min ago';
  if (diffMin < 60) return `${diffMin} mins ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr === 1) return '1 hr ago';
  if (diffHr < 24) return `${diffHr} hrs ago`;
  return formatDateShort(isoString);
}

export function getInitials(name = '') {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
}

export function cleanIndianPhone(raw) {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  if (digits.length === 10) return digits;
  if (digits.length > 10) return digits.slice(-10);
  return '';
}

export function formatMaskedIndianPhone(raw) {
  const clean = cleanIndianPhone(raw);
  if (clean.length === 10) {
    return `+91-XXXXXX${clean.slice(-4)}`;
  }
  return raw ? String(raw) : 'Parent Phone';
}

export function exportToCSV(filename, headers, rows) {
  const escapeCell = (val) => {
    const str = val === null || val === undefined ? '' : String(val);
    if (/[",\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvContent = [
    headers.map(escapeCell).join(','),
    ...rows.map((row) => row.map(escapeCell).join(',')),
  ].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
