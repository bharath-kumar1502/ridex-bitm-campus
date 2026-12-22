// Supabase Edge Function: gate-scan
// Validates rotating Security Gate QR tokens server-side using HMAC-SHA256,
// server-clock expiry (40s), GPS geofence (150m), pass ownership/transition,
// 90s one-time replay protection, and triggers send-parent-exit-email on exit.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const GATE_QR_MAX_AGE_SECONDS = 40;
const GATE_RADIUS_METERS = 150;
const GATE_TOKEN_REPLAY_TTL_SECONDS = 90;

const BITM_GATE_COORDS = {
  lat: 15.1682,
  lng: 76.8506,
  checkpoint: 'BITM Main Gate #1',
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(payload: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function computeHmacSignature(
  secret: string,
  gateId: string,
  issuedAt: number
): Promise<string> {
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

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatIstTime(isoString: string): string {
  try {
    return new Date(isoString).toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return isoString;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
  }

  const secret = Deno.env.get('GATE_QR_SIGNING_SECRET')?.trim();
  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim();
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim();

  if (!secret || !supabaseUrl || !serviceRoleKey) {
    return jsonResponse({
      ok: false,
      error: 'Server verification is not configured.',
    });
  }

  try {
    const body = await req.json();
    const rawToken = body?.token;
    const passId = String(body?.passId || '').trim();
    const studentId = String(body?.studentId || '').trim();
    const studentUsn = String(body?.studentUsn || '').trim().toUpperCase();
    const lat = Number(body?.lat);
    const lng = Number(body?.lng);

    // 1. Parse and verify token structure, HMAC signature, and server clock age (<= 40s)
    let parsedToken: { gate_id?: string; issued_at?: number; signature?: string } | null = null;
    if (typeof rawToken === 'string') {
      try {
        parsedToken = JSON.parse(rawToken.trim());
      } catch {
        parsedToken = null;
      }
    } else if (rawToken && typeof rawToken === 'object') {
      parsedToken = rawToken;
    }

    const gateId = String(parsedToken?.gate_id || '').trim();
    const issuedAt = Number(parsedToken?.issued_at);
    const signature = String(parsedToken?.signature || '').trim();

    if (!gateId || !Number.isFinite(issuedAt) || !signature) {
      return jsonResponse({
        ok: false,
        code: 'EXPIRED_OR_INVALID',
        error: 'Gate code expired, scan again',
        message: 'Gate code expired, scan again',
      });
    }

    const expectedSig = await computeHmacSignature(secret, gateId, issuedAt);
    if (!timingSafeEqualStr(signature, expectedSig)) {
      return jsonResponse({
        ok: false,
        code: 'EXPIRED_OR_INVALID',
        error: 'Gate code expired, scan again',
        message: 'Gate code expired, scan again',
      });
    }

    const serverNowSec = Math.floor(Date.now() / 1000);
    const ageSeconds = serverNowSec - issuedAt;
    if (ageSeconds < -5 || ageSeconds > GATE_QR_MAX_AGE_SECONDS) {
      return jsonResponse({
        ok: false,
        code: 'EXPIRED',
        error: 'Gate code expired, scan again',
        message: 'Gate code expired, scan again',
      });
    }

    // 2. Verify GPS coordinates within 150m of BITM gate
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return jsonResponse({
        ok: false,
        code: 'OUTSIDE_GEOFENCE',
        error: 'Not at the gate',
        message: 'Not at the gate',
      });
    }

    const distanceMeters = Math.round(
      haversineMeters(lat, lng, BITM_GATE_COORDS.lat, BITM_GATE_COORDS.lng)
    );
    if (distanceMeters > GATE_RADIUS_METERS) {
      return jsonResponse({
        ok: false,
        code: 'OUTSIDE_GEOFENCE',
        distanceMeters,
        error: 'Not at the gate',
        message: 'Not at the gate',
      });
    }

    // 3. Load pass from Supabase and verify student ownership & status transition
    if (!passId || (!studentId && !studentUsn)) {
      return jsonResponse({
        ok: false,
        code: 'NO_APPROVED_PASS',
        error: 'No approved pass',
        message: 'No approved pass',
      });
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: passRow, error: passErr } = await admin
      .from('gate_passes')
      .select('*')
      .eq('id', passId)
      .maybeSingle();

    if (passErr || !passRow) {
      return jsonResponse({
        ok: false,
        code: 'NO_APPROVED_PASS',
        error: 'No approved pass',
        message: 'No approved pass',
      });
    }

    const ownsPass =
      (studentId && String(passRow.student_id || '') === studentId) ||
      (studentUsn && String(passRow.usn || '').toUpperCase() === studentUsn);
    if (!ownsPass) {
      return jsonResponse({
        ok: false,
        code: 'NO_APPROVED_PASS',
        error: 'No approved pass',
        message: 'No approved pass',
      });
    }

    const isRejected =
      passRow.status === 'REJECTED' || passRow.warden_approval_status === 'WARDEN_REJECTED';
    const isWardenPending =
      passRow.student_residence_type === 'Hosteller' &&
      passRow.warden_approval_status === 'PENDING_WARDEN';

    if (isRejected || isWardenPending) {
      return jsonResponse({
        ok: false,
        code: 'NO_APPROVED_PASS',
        error: 'No approved pass',
        message: 'No approved pass',
      });
    }

    const isAlreadyUsed =
      passRow.status === 'RETURNED' ||
      (passRow.status === 'APPROVED' && Boolean(passRow.not_returning_today) && Boolean(passRow.exit_time));

    if (isAlreadyUsed) {
      return jsonResponse({
        ok: false,
        code: 'PASS_USED',
        error: 'Pass already used',
        message: 'Pass already used',
      });
    }

    const isExitTransition =
      passRow.status === 'PENDING' || (passRow.status === 'APPROVED' && !passRow.exit_time);
    const isReturnTransition =
      passRow.status === 'APPROVED' && Boolean(passRow.exit_time) && !passRow.not_returning_today;

    if (!isExitTransition && !isReturnTransition) {
      return jsonResponse({
        ok: false,
        code: 'NO_APPROVED_PASS',
        error: 'No approved pass',
        message: 'No approved pass',
      });
    }

    // 4. One-time replay protection (store token_hash + pass_id for 90s)
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const expiresIso = new Date(nowMs + GATE_TOKEN_REPLAY_TTL_SECONDS * 1000).toISOString();
    const tokenHash = await sha256Hex(`${gateId}:${issuedAt}:${signature}`);

    await admin.from('gate_used_tokens').delete().lt('expires_at', nowIso);

    const { error: replayInsertErr } = await admin.from('gate_used_tokens').insert({
      token_hash: tokenHash,
      pass_id: passRow.id,
      used_at: nowIso,
      expires_at: expiresIso,
    });

    if (replayInsertErr) {
      return jsonResponse({
        ok: false,
        code: 'TOKEN_REPLAY',
        error: 'Pass already used',
        message: 'Pass already used',
      });
    }

    // 5. Execute atomic transition + invoke send-parent-exit-email
    let studentRow: Record<string, unknown> | null = null;
    const { data: stuData } = await admin
      .from('students')
      .select('id, usn, name, department, proctor_id, parent_email')
      .or(`id.eq.${passRow.student_id || ''},usn.eq.${String(passRow.usn || '').toUpperCase()}`)
      .limit(1);
    if (stuData && stuData.length > 0) {
      studentRow = stuData[0];
    }

    const cleanUsn = String(passRow.usn || '').trim().toUpperCase();
    const parentEmail =
      String(studentRow?.parent_email || '').trim().toLowerCase() ||
      (cleanUsn ? `parent.${cleanUsn.toLowerCase()}@bitm-demo.edu.in` : '');

    let emailAlertStatus = 'FAILED';
    let emailSentAt = nowIso;
    let emailError = '';

    const triggerParentEmail = async (alertType: 'EXIT' | 'RETURN', exitIso: string, retIso?: string) => {
      if (!parentEmail) return;
      try {
        const res = await fetch(`${supabaseUrl}/functions/v1/send-parent-exit-email`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: serviceRoleKey,
            Authorization: `Bearer ${serviceRoleKey}`,
          },
          body: JSON.stringify({
            studentName: passRow.student_name,
            usn: cleanUsn,
            parentEmail,
            passId: passRow.id,
            destination: passRow.destination || passRow.reason,
            reason: passRow.reason,
            exitTime: formatIstTime(exitIso),
            expectedReturn:
              alertType === 'RETURN'
                ? 'Returned Safely'
                : passRow.not_returning_today
                  ? 'Final Exit'
                  : passRow.expected_return_time || 'Scheduled Return',
            alertType,
            returnTime: retIso ? formatIstTime(retIso) : undefined,
          }),
        });
        const emailData = await res.json();
        if (emailData?.emailAlertStatus) {
          emailAlertStatus = String(emailData.emailAlertStatus);
          emailSentAt = String(emailData.emailSentAt || nowIso);
        }
        if (emailData?.error) {
          emailError = String(emailData.error);
        }
      } catch (e) {
        emailAlertStatus = 'FAILED';
        emailError = e instanceof Error ? e.message : 'Email request failed';
      }
    };

    if (isExitTransition) {
      await triggerParentEmail('EXIT', nowIso);

      const { data: updatedPass, error: updErr } = await admin
        .from('gate_passes')
        .update({
          status: 'APPROVED',
          exit_time: nowIso,
          approved_by: `Gate QR Verified (${BITM_GATE_COORDS.checkpoint})`,
          gate_checkpoint: BITM_GATE_COORDS.checkpoint,
          email_alert_status: emailAlertStatus,
          email_sent_at: emailSentAt,
        })
        .eq('id', passRow.id)
        .select('*')
        .single();

      if (updErr || !updatedPass) {
        return jsonResponse({
          ok: false,
          error: updErr?.message || 'Could not update pass status.',
        });
      }

      if (studentRow?.proctor_id) {
        await admin
          .from('proctor_notifications')
          .insert({
            id: `pnot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            staff_id: studentRow.proctor_id,
            student_id: passRow.student_id,
            student_name: passRow.student_name,
            student_usn: cleanUsn,
            gate_pass_id: passRow.id,
            exit_time: nowIso,
            reason: passRow.reason,
            destination: passRow.destination || '',
            expected_return_time: passRow.expected_return_time || '',
            not_returning_today: Boolean(passRow.not_returning_today),
            status: 'unread',
            created_at: nowIso,
          })
          .then(() => {})
          .catch(() => {});
      }

      return jsonResponse({
        ok: true,
        outcome: passRow.not_returning_today ? 'FINAL_EXIT_APPROVED' : 'EXIT_APPROVED',
        pass: updatedPass,
        timestamp: nowIso,
        distanceMeters,
        parentEmail,
        emailAlertStatus,
        emailSentAt,
        emailError: emailError || null,
        message: passRow.not_returning_today
          ? `Final Exit logged at ${formatIstTime(nowIso)}.`
          : `Exit logged at ${formatIstTime(nowIso)}.`,
      });
    }

    // Return transition: APPROVED (exit logged, returning) -> RETURNED
    const exitIso = String(passRow.exit_time || nowIso);
    await triggerParentEmail('RETURN', exitIso, nowIso);

    const { data: updatedReturnPass, error: retErr } = await admin
      .from('gate_passes')
      .update({
        status: 'RETURNED',
        return_time: nowIso,
        student_marked_return: true,
        return_verified_by_security: true,
        email_alert_status: emailAlertStatus,
        email_sent_at: emailSentAt,
      })
      .eq('id', passRow.id)
      .select('*')
      .single();

    if (retErr || !updatedReturnPass) {
      return jsonResponse({ ok: false, error: 'Could not update pass return status.' });
    }

    return jsonResponse({
      ok: true,
      outcome: 'RETURN_VERIFIED',
      pass: updatedReturnPass,
      timestamp: nowIso,
      distanceMeters,
      parentEmail,
      emailAlertStatus,
      emailSentAt,
      emailError: emailError || null,
      message: `Campus return logged at ${formatIstTime(nowIso)}.`,
    });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err instanceof Error ? err.message : 'Unexpected server scan error',
      message: err instanceof Error ? err.message : 'Unexpected server scan error',
    });
  }
});
