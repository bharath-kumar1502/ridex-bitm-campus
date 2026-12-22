// Supabase Edge Function: send-parent-sms
// Dispatches automated parent departure alerts via Fast2SMS BulkV2 API (`route: "q"`)
// Falls back cleanly to Simulation mode when FAST2SMS_API_KEY is not configured.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function sanitizeGsmAscii(input: unknown): string {
  return String(input ?? '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanIndianPhone(raw: unknown): string {
  const digits = String(raw ?? '').replace(/[^0-9]/g, '');
  if (digits.length === 10) return digits;
  if (digits.length > 10) return digits.slice(-10);
  return '';
}

function buildPlainGsmMessage(params: {
  studentName: string;
  usn: string;
  exitTime: string;
  destination: string;
  reason: string;
  expectedReturn: string;
}): string {
  const name = sanitizeGsmAscii(params.studentName) || 'Student';
  const usn = sanitizeGsmAscii(params.usn).toUpperCase();
  const exitTime = sanitizeGsmAscii(params.exitTime) || 'now';
  const expectedReturn = sanitizeGsmAscii(params.expectedReturn) || 'Final Exit';
  let destination = sanitizeGsmAscii(params.destination) || 'Campus Exit';
  let reason = sanitizeGsmAscii(params.reason) || 'Outpass';

  const formatMsg = (d: string, r: string) =>
    `RIDEX Alert: ${name} (${usn}) exited BITM Ballari at ${exitTime} for ${d} (${r}). Expected return: ${expectedReturn}.`;

  let msg = formatMsg(destination, reason);
  if (msg.length <= 160) return msg;

  // Preserve the required template while keeping total GSM length <= 160 chars
  if (reason.length > 16) {
    reason = `${reason.slice(0, 14).trim()}..`;
    msg = formatMsg(destination, reason);
  }
  if (msg.length > 160 && destination.length > 18) {
    const excess = msg.length - 160;
    const targetLen = Math.max(8, destination.length - excess - 2);
    destination = `${destination.slice(0, targetLen).trim()}..`;
    msg = formatMsg(destination, reason);
  }
  return msg.slice(0, 160);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(
      JSON.stringify({ ok: false, smsStatus: 'FAILED', error: 'Method not allowed. Use POST.' }),
      {
        status: 405,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }

  try {
    const body = await req.json();
    const cleanPhone = cleanIndianPhone(body?.parentPhone);
    const smsSentAt = new Date().toISOString();

    if (cleanPhone.length !== 10) {
      return new Response(
        JSON.stringify({
          ok: false,
          smsStatus: 'FAILED',
          smsSentAt,
          error: 'Valid 10-digit Indian parentPhone number is required.',
        }),
        {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const maskedPhone = `+91-XXXXXX${cleanPhone.slice(-4)}`;
    const message = buildPlainGsmMessage({
      studentName: body?.studentName,
      usn: body?.usn,
      exitTime: body?.exitTime,
      destination: body?.destination,
      reason: body?.reason,
      expectedReturn: body?.expectedReturn,
    });

    const apiKey = Deno.env.get('FAST2SMS_API_KEY')?.trim();

    // Graceful Simulation Fallback when FAST2SMS_API_KEY secret is not configured yet
    if (!apiKey) {
      console.log(`[send-parent-sms SIMULATED] To ${maskedPhone}: ${message}`);
      return new Response(
        JSON.stringify({
          ok: true,
          smsStatus: 'SIMULATED',
          simulated: true,
          smsSentAt,
          phone: cleanPhone,
          maskedPhone,
          message,
          provider: 'simulation',
          details: 'FAST2SMS_API_KEY secret not set; simulated SMS dispatch cleanly.',
        }),
        {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const fast2Res = await fetch('https://www.fast2sms.com/dev/bulkV2', {
      method: 'POST',
      headers: {
        authorization: apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        route: 'q',
        message,
        language: 'english',
        flash: 0,
        numbers: cleanPhone,
      }),
    });

    let fast2Data: Record<string, unknown> = {};
    try {
      fast2Data = await fast2Res.json();
    } catch {
      fast2Data = {};
    }

    if (fast2Res.ok && fast2Data?.return === true) {
      return new Response(
        JSON.stringify({
          ok: true,
          smsStatus: 'SENT',
          simulated: false,
          smsSentAt,
          phone: cleanPhone,
          maskedPhone,
          message,
          provider: 'fast2sms',
          requestId: fast2Data.request_id ?? null,
          raw: fast2Data,
        }),
        {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const errDetails = Array.isArray(fast2Data?.message)
      ? fast2Data.message.join(', ')
      : String(fast2Data?.message || `Fast2SMS HTTP ${fast2Res.status}`);

    return new Response(
      JSON.stringify({
        ok: false,
        smsStatus: 'FAILED',
        simulated: false,
        smsSentAt,
        phone: cleanPhone,
        maskedPhone,
        message,
        provider: 'fast2sms',
        error: errDetails,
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
        smsStatus: 'FAILED',
        smsSentAt: new Date().toISOString(),
        error: err instanceof Error ? err.message : 'Unexpected Edge Function error',
      }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }
});
