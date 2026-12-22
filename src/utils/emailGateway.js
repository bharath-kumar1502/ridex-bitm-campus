// RIDEX Campus Parent Email Alert Dispatcher
// Invokes Supabase Edge Function `send-parent-exit-email` (backed by Brevo Transactional Email API)
// Falls back cleanly to Simulation Mode when Edge Function / BREVO_API_KEY is not configured.

export function cleanParentEmail(raw) {
  const email = String(raw || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
}

export function getDemoParentEmail(usn) {
  const cleanUsn = String(usn || '').trim().toLowerCase();
  return cleanUsn ? `parent.${cleanUsn}@bitm-demo.edu.in` : 'parent.demo@bitm-demo.edu.in';
}

export function buildParentExitEmailSummary({
  studentName,
  usn,
  passId,
  destination,
  reason,
  exitTime,
  expectedReturn,
  alertType = 'EXIT',
  returnTime,
}) {
  if (alertType === 'RETURN') {
    return `RIDEX Return Alert: ${studentName} (${usn}) returned to BITM Ballari campus on Pass ${passId} at ${returnTime || exitTime}.`;
  }
  return `RIDEX Gate Exit Alert: ${studentName} (${usn}) exited BITM Ballari at ${exitTime} for ${destination} (${reason}) on Pass ${passId}. Expected return: ${expectedReturn || 'Final Exit'}.`;
}

export async function invokeParentExitEmailEdgeFunction({
  supabaseClient,
  studentName,
  usn,
  parentEmail,
  passId,
  destination,
  reason,
  exitTime,
  expectedReturn,
  alertType = 'EXIT',
  returnTime,
}) {
  const cleanEmail = cleanParentEmail(parentEmail);
  const emailSentAt = new Date().toISOString();
  const summary = buildParentExitEmailSummary({
    studentName,
    usn,
    passId,
    destination,
    reason,
    exitTime,
    expectedReturn,
    alertType,
    returnTime,
  });

  if (!cleanEmail) {
    return {
      ok: false,
      emailAlertStatus: 'FAILED',
      emailSentAt,
      parentEmail: '',
      summary,
      error: 'Student does not have a valid parent_email address registered.',
    };
  }

  if (supabaseClient?.functions) {
    try {
      const { data, error } = await supabaseClient.functions.invoke('send-parent-exit-email', {
        body: {
          studentName,
          usn,
          parentEmail: cleanEmail,
          passId,
          destination,
          reason,
          exitTime,
          expectedReturn,
          alertType,
          returnTime,
        },
      });

      if (!error && data && data.emailAlertStatus) {
        return {
          ok: Boolean(data.ok),
          emailAlertStatus: data.emailAlertStatus,
          emailSentAt: data.emailSentAt || emailSentAt,
          parentEmail: data.parentEmail || cleanEmail,
          subject: data.subject || '',
          summary,
          provider: data.provider || 'brevo-edge',
          error: data.error || null,
        };
      }
      if (error) {
        console.warn('Edge Function invoke fallback triggered:', error.message || error);
      }
    } catch (fnErr) {
      console.warn('Edge Function unreachable, using Simulation fallback:', fnErr?.message);
    }
  }

  return {
    ok: true,
    emailAlertStatus: 'SIMULATED',
    emailSentAt,
    parentEmail: cleanEmail,
    summary,
    provider: 'simulation-fallback',
  };
}

export function getPassEmailBadgeMeta(pass, fallbackEmailLog = null) {
  const rawStatus =
    pass?.emailAlertStatus ||
    pass?.smsStatus ||
    (fallbackEmailLog?.status === 'FAILED'
      ? 'FAILED'
      : fallbackEmailLog?.status === 'SIMULATED'
        ? 'SIMULATED'
        : fallbackEmailLog
          ? 'SENT'
          : null);

  if (!rawStatus) return null;
  if (rawStatus === 'SENT') {
    return {
      status: 'SENT',
      label: 'Email Sent',
      className: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-400',
    };
  }
  if (rawStatus === 'SIMULATED') {
    return {
      status: 'SIMULATED',
      label: 'Email Simulated',
      className: 'border-white/[0.1] bg-[#090A0F] text-slate-300',
    };
  }
  return {
    status: 'FAILED',
    label: 'Email Failed',
    className: 'border-rose-500/25 bg-rose-500/10 text-rose-400',
  };
}
