// Supabase Edge Function: send-parent-exit-email
// Sends automated parent campus exit / return alerts via Resend REST API (`https://api.resend.com/emails`).
// Falls back cleanly to Simulation Mode when RESEND_API_KEY is not configured.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cleanEmailAddress(raw: unknown): string {
  const email = String(raw ?? '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
}

function buildExitAlertHtml(params: {
  studentName: string;
  usn: string;
  passId: string;
  destination: string;
  reason: string;
  exitTime: string;
  expectedReturn: string;
  alertType: string;
  returnTime?: string;
}): string {
  const isReturn = params.alertType === 'RETURN';
  const badgeText = isReturn
    ? 'Campus Return Confirmation'
    : 'Gate Exit Approved';
  const titleText = isReturn
    ? 'BITM Ballari • RIDEX Campus Return Alert'
    : 'BITM Ballari • RIDEX Gate Exit Alert';
  const summaryText = isReturn
    ? `Your ward <strong>${escapeHtml(params.studentName)}</strong> (${escapeHtml(params.usn)}) has safely returned to BITM Ballari campus.`
    : `Your ward <strong>${escapeHtml(params.studentName)}</strong> (${escapeHtml(params.usn)}) has checked out of BITM Ballari campus via Security Gate approval.`;

  return `
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(titleText)}</title>
  </head>
  <body style="margin:0;padding:24px;background-color:#090D16;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#F8FAFC;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#0F172A;border:1px solid #1E293B;border-radius:18px;overflow:hidden;box-shadow:0 16px 40px rgba(0,0,0,0.45);">
      <tr>
        <td style="background:linear-gradient(135deg,#1E1B4B,#4338CA);padding:24px 28px;border-bottom:1px solid #312E81;color:#FFFFFF;">
          <p style="margin:0;font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:#67E8F9;">
            ${escapeHtml(badgeText)}
          </p>
          <h1 style="margin:6px 0 0;font-size:20px;font-weight:800;line-height:1.3;color:#FFFFFF;">
            ${escapeHtml(titleText)}
          </h1>
        </td>
      </tr>
      <tr>
        <td style="padding:24px 28px;background:#0F172A;">
          <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#CBD5E1;">
            Dear Parent / Guardian,<br /><br />
            ${summaryText}
          </p>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;background:#090D16;border:1px solid #1E293B;border-radius:12px;">
            <tr>
              <td style="padding:11px 14px;border-bottom:1px solid #1E293B;font-size:12px;color:#94A3B8;width:42%;">Pass ID</td>
              <td style="padding:11px 14px;border-bottom:1px solid #1E293B;font-size:13px;font-weight:700;font-family:monospace;color:#F8FAFC;">${escapeHtml(params.passId)}</td>
            </tr>
            <tr>
              <td style="padding:11px 14px;border-bottom:1px solid #1E293B;font-size:12px;color:#94A3B8;">Student Name</td>
              <td style="padding:11px 14px;border-bottom:1px solid #1E293B;font-size:13px;font-weight:700;color:#F8FAFC;">${escapeHtml(params.studentName)}</td>
            </tr>
            <tr>
              <td style="padding:11px 14px;border-bottom:1px solid #1E293B;font-size:12px;color:#94A3B8;">USN</td>
              <td style="padding:11px 14px;border-bottom:1px solid #1E293B;font-size:13px;font-weight:700;font-family:monospace;color:#818CF8;">${escapeHtml(params.usn)}</td>
            </tr>
            <tr>
              <td style="padding:11px 14px;border-bottom:1px solid #1E293B;font-size:12px;color:#94A3B8;">Destination</td>
              <td style="padding:11px 14px;border-bottom:1px solid #1E293B;font-size:13px;font-weight:600;color:#F8FAFC;">${escapeHtml(params.destination)}</td>
            </tr>
            <tr>
              <td style="padding:11px 14px;border-bottom:1px solid #1E293B;font-size:12px;color:#94A3B8;">Reason</td>
              <td style="padding:11px 14px;border-bottom:1px solid #1E293B;font-size:13px;font-weight:600;color:#F8FAFC;">${escapeHtml(params.reason)}</td>
            </tr>
            <tr>
              <td style="padding:11px 14px;border-bottom:1px solid #1E293B;font-size:12px;color:#94A3B8;">Approved Exit Time</td>
              <td style="padding:11px 14px;border-bottom:1px solid #1E293B;font-size:13px;font-weight:700;color:#34D399;">${escapeHtml(params.exitTime)}</td>
            </tr>
            <tr>
              <td style="padding:11px 14px;font-size:12px;color:#94A3B8;">${isReturn ? 'Verified Return Time' : 'Expected Return Time'}</td>
              <td style="padding:11px 14px;font-size:13px;font-weight:700;color:#F8FAFC;">${escapeHtml(isReturn ? params.returnTime || params.exitTime : params.expectedReturn || 'Final Exit')}</td>
            </tr>
          </table>
          <p style="margin:18px 0 0;font-size:12px;line-height:1.5;color:#64748B;">
            Sent automatically by <strong style="color:#CBD5E1;">RIDEX Campus Security • BITM Ballari</strong>.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`.trim();
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(
      JSON.stringify({ ok: false, emailAlertStatus: 'FAILED', error: 'Method not allowed. Use POST.' }),
      {
        status: 405,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }

  try {
    const body = await req.json();
    const cleanEmail = cleanEmailAddress(body?.parentEmail);
    const emailSentAt = new Date().toISOString();

    if (!cleanEmail) {
      return new Response(
        JSON.stringify({
          ok: false,
          emailAlertStatus: 'FAILED',
          emailSentAt,
          error: 'Valid parentEmail address is required.',
        }),
        {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const studentName = String(body?.studentName || 'Student').trim();
    const usn = String(body?.usn || '').trim().toUpperCase();
    const passId = String(body?.passId || 'RIDEX-PASS').trim();
    const destination = String(body?.destination || 'Off Campus').trim();
    const reason = String(body?.reason || 'Outpass').trim();
    const exitTime = String(body?.exitTime || 'Just now').trim();
    const expectedReturn = String(body?.expectedReturn || 'Final Exit').trim();
    const alertType = String(body?.alertType || 'EXIT').toUpperCase();
    const returnTime = body?.returnTime ? String(body.returnTime).trim() : undefined;

    const subject =
      alertType === 'RETURN'
        ? `RIDEX Campus Return Alert: ${studentName} (${usn})`
        : `RIDEX Gate Exit Alert: ${studentName} (${usn})`;

    const htmlContent = buildExitAlertHtml({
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

    const brevoApiKey = Deno.env.get('BREVO_API_KEY')?.trim();
    const brevoSenderEmail = Deno.env.get('BREVO_SENDER_EMAIL')?.trim();

    // Graceful Simulation Fallback when BREVO_API_KEY is not configured yet
    if (!brevoApiKey) {
      console.log(`[send-parent-exit-email SIMULATED] To ${cleanEmail}: ${subject}`);
      return new Response(
        JSON.stringify({
          ok: true,
          emailAlertStatus: 'SIMULATED',
          simulated: true,
          emailSentAt,
          parentEmail: cleanEmail,
          subject,
          provider: 'simulation',
          details: 'BREVO_API_KEY secret not configured; simulated parent email alert.',
        }),
        {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    if (!brevoSenderEmail) {
      return new Response(
        JSON.stringify({
          ok: false,
          emailAlertStatus: 'FAILED',
          simulated: false,
          emailSentAt,
          parentEmail: cleanEmail,
          subject,
          provider: 'brevo',
          error: 'BREVO_SENDER_EMAIL secret not configured in Supabase Edge Function secrets.',
        }),
        {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const brevoRes = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        accept: 'application/json',
        'api-key': brevoApiKey,
      },
      body: JSON.stringify({
        sender: {
          name: 'RIDEX Campus Security • BITM',
          email: brevoSenderEmail,
        },
        to: [{ email: cleanEmail }],
        subject,
        htmlContent,
      }),
    });

    let brevoData: Record<string, unknown> = {};
    try {
      brevoData = await brevoRes.json();
    } catch {
      brevoData = {};
    }

    if (brevoRes.ok) {
      return new Response(
        JSON.stringify({
          ok: true,
          emailAlertStatus: 'SENT',
          simulated: false,
          emailSentAt,
          parentEmail: cleanEmail,
          subject,
          provider: 'brevo',
          messageId: brevoData?.messageId || null,
        }),
        {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const errMsg =
      String(brevoData?.message || brevoData?.code || `Brevo HTTP ${brevoRes.status}`);

    return new Response(
      JSON.stringify({
        ok: false,
        emailAlertStatus: 'FAILED',
        simulated: false,
        emailSentAt,
        parentEmail: cleanEmail,
        subject,
        provider: 'brevo',
        error: errMsg,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({
        ok: false,
        emailAlertStatus: 'FAILED',
        emailSentAt: new Date().toISOString(),
        error: err instanceof Error ? err.message : 'Unexpected Edge Function error',
      }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }
});
