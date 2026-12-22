// Supabase Edge Function: gate-token
// Issues short-lived HMAC-SHA256 signed tokens for Security Gate QR codes.
// Signing secret lives exclusively in Edge Function secrets (`GATE_QR_SIGNING_SECRET`).

const GATE_QR_ROTATE_SECONDS = 25;
const GATE_QR_MAX_AGE_SECONDS = 40;
const GATE_QR_FETCH_AHEAD_SECONDS = 3;
const DEFAULT_GATE_ID = 'BITM-MAIN-GATE-1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function signGatePayload(secret: string, gateId: string, issuedAt: number): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(`${gateId}:${issuedAt}`));
  return toBase64Url(new Uint8Array(sigBuf));
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(
      JSON.stringify({ ok: false, error: 'Method not allowed. Use POST.' }),
      { status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const secret = Deno.env.get('GATE_QR_SIGNING_SECRET')?.trim();
  if (!secret) {
    return new Response(
      JSON.stringify({ ok: false, error: 'GATE_QR_SIGNING_SECRET is not configured.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  let gateId = DEFAULT_GATE_ID;
  try {
    const body = await req.json();
    const candidate = String(body?.gateId || '').trim();
    if (candidate) gateId = candidate.slice(0, 64);
  } catch {
    // Empty body falls back to default gate ID
  }

  const issuedAt = Math.floor(Date.now() / 1000);
  const signature = await signGatePayload(secret, gateId, issuedAt);
  const token = JSON.stringify({
    gate_id: gateId,
    issued_at: issuedAt,
    signature,
  });

  return new Response(
    JSON.stringify({
      ok: true,
      gate_id: gateId,
      issued_at: issuedAt,
      rotate_seconds: GATE_QR_ROTATE_SECONDS,
      max_age_seconds: GATE_QR_MAX_AGE_SECONDS,
      fetch_ahead_seconds: GATE_QR_FETCH_AHEAD_SECONDS,
      signature,
      token,
    }),
    { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  );
});
