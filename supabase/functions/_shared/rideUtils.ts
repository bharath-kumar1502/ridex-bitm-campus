import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};

export function jsonResponse(payload: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

export function createAdminClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL')?.trim();
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim();
  if (!url || !key) {
    throw new Error('Supabase server environment missing.');
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export interface VerifiedRidexActor {
  ridexId: string;
  role: string;
  gender: string;
  usn: string;
  email: string;
}

export async function verifyRidexActor(
  req: Request,
  admin: SupabaseClient
): Promise<{ actor?: VerifiedRidexActor; errorResponse?: Response }> {
  const authHeader = req.headers.get('authorization') || '';
  const jwt = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!jwt) {
    return { errorResponse: jsonResponse({ ok: false, error: 'Authentication required.' }, 401) };
  }

  const { data, error } = await admin.auth.getUser(jwt);
  if (error || !data?.user) {
    return { errorResponse: jsonResponse({ ok: false, error: 'Invalid session token.' }, 401) };
  }

  const appMeta = (data.user.app_metadata || {}) as Record<string, unknown>;
  const ridexId = String(appMeta.ridex_id || '').trim();
  const role = String(appMeta.ridex_role || '').trim();
  if (!ridexId || !role) {
    return { errorResponse: jsonResponse({ ok: false, error: 'Incomplete RIDEX session.' }, 403) };
  }

  return {
    actor: {
      ridexId,
      role,
      gender: String(appMeta.ridex_gender || 'Male'),
      usn: String(appMeta.ridex_usn || ''),
      email: String(data.user.email || ''),
    },
  };
}

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function formatIstClock(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return iso;
  }
}

function base64UrlEncodeBytes(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlEncodeStr(str: string): string {
  return base64UrlEncodeBytes(new TextEncoder().encode(str));
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const b64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

async function getFcmAccessToken(serviceAccount: Record<string, string>): Promise<string | null> {
  try {
    const now = Math.floor(Date.now() / 1000);
    const header = base64UrlEncodeStr(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const payload = base64UrlEncodeStr(
      JSON.stringify({
        iss: serviceAccount.client_email,
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: 'https://oauth2.googleapis.com/token',
        iat: now,
        exp: now + 3500,
      })
    );
    const unsigned = `${header}.${payload}`;
    const key = await crypto.subtle.importKey(
      'pkcs8',
      pemToArrayBuffer(serviceAccount.private_key),
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const sig = await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      key,
      new TextEncoder().encode(unsigned)
    );
    const assertion = `${unsigned}.${base64UrlEncodeBytes(new Uint8Array(sig))}`;
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${encodeURIComponent(
        assertion
      )}`,
    });
    if (!tokenRes.ok) return null;
    const tokenJson = await tokenRes.json();
    return tokenJson.access_token || null;
  } catch {
    return null;
  }
}

export async function sendFcmPushToUsers(
  admin: SupabaseClient,
  userIds: string[],
  notification: { title: string; body: string; data?: Record<string, string> }
) {
  if (!userIds.length) return { sent: 0, configured: false };
  const rawAccount = Deno.env.get('FCM_SERVICE_ACCOUNT')?.trim();
  if (!rawAccount) return { sent: 0, configured: false };

  let parsedAccount: Record<string, string>;
  try {
    parsedAccount = JSON.parse(rawAccount);
  } catch {
    return { sent: 0, configured: false };
  }
  const projectId = parsedAccount.project_id;
  if (!projectId || !parsedAccount.private_key || !parsedAccount.client_email) {
    return { sent: 0, configured: false };
  }

  const { data: tokenRows } = await admin
    .from('push_tokens')
    .select('token')
    .in('user_id', userIds);

  const tokens = (tokenRows || []).map((r) => String(r.token || '')).filter(Boolean);
  if (!tokens.length) return { sent: 0, configured: true };

  const accessToken = await getFcmAccessToken(parsedAccount);
  if (!accessToken) return { sent: 0, configured: true };

  let sent = 0;
  await Promise.all(
    tokens.map(async (fcmToken) => {
      try {
        const res = await fetch(
          `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify({
              message: {
                token: fcmToken,
                notification: {
                  title: notification.title,
                  body: notification.body,
                },
                data: notification.data || {},
                android: {
                  priority: 'HIGH',
                },
              },
            }),
          }
        );
        if (res.ok) sent += 1;
      } catch {
        // Ignore single-device delivery error
      }
    })
  );

  return { sent, configured: true };
}

export async function dispatchRideOffersBatch(params: {
  admin: SupabaseClient;
  ride: Record<string, unknown>;
  batchNo: number;
  radiusMeters: number;
}) {
  const { admin, ride, batchNo, radiusMeters } = params;
  const freshCutoff = new Date(Date.now() - 60 * 1000).toISOString();

  // 1. Fetch online, verified, same-gender riders seen within 60s
  const { data: presRows } = await admin
    .from('rider_presence')
    .select('rider_id, last_lat, last_lng, vehicle_type, gender, is_verified, updated_at')
    .eq('is_online', true)
    .eq('is_verified', true)
    .eq('gender', String(ride.passenger_gender))
    .gte('updated_at', freshCutoff);

  if (!presRows || presRows.length === 0) return [];

  const candidateIds = presRows
    .map((p) => String(p.rider_id))
    .filter((id) => id !== String(ride.passenger_id));
  if (!candidateIds.length) return [];

  // 2. Check existing offers, busy status, verification, and suspension
  const [studentsRes, existingOffersRes, busyRidesRes] = await Promise.all([
    admin
      .from('students')
      .select('id, is_verified, vehicle_type, suspended_until')
      .in('id', candidateIds),
    admin.from('ride_offers').select('rider_id').eq('ride_id', ride.id),
    admin
      .from('rides')
      .select('rider_id')
      .in('rider_id', candidateIds)
      .in('status', ['accepted', 'arrived', 'started']),
  ]);

  const studentById = new Map((studentsRes.data || []).map((s) => [String(s.id), s]));
  const alreadyOffered = new Set((existingOffersRes.data || []).map((o) => String(o.rider_id)));
  const busyRiders = new Set((busyRidesRes.data || []).map((r) => String(r.rider_id)));
  const nowMs = Date.now();
  const vehiclePref = String(ride.vehicle_pref || 'any').toLowerCase();

  const ranked = presRows
    .filter((p) => {
      const id = String(p.rider_id);
      if (id === String(ride.passenger_id)) return false;
      if (alreadyOffered.has(id) || busyRiders.has(id)) return false;
      const stu = studentById.get(id);
      if (!stu || stu.is_verified === false) return false;
      if (stu.suspended_until && new Date(stu.suspended_until).getTime() > nowMs) return false;
      const vType = String(stu.vehicle_type || p.vehicle_type || '').toLowerCase();
      if (vType === 'none' || !vType) return false;
      if (vehiclePref !== 'any' && vType !== vehiclePref) return false;
      if (!Number.isFinite(Number(p.last_lat)) || !Number.isFinite(Number(p.last_lng))) return false;
      return true;
    })
    .map((p) => {
      const distM = Math.round(
        haversineMeters(
          Number(p.last_lat),
          Number(p.last_lng),
          Number(ride.pickup_lat),
          Number(ride.pickup_lng)
        )
      );
      return { rider_id: String(p.rider_id), distM };
    })
    .filter((c) => c.distM <= radiusMeters)
    .sort((a, b) => a.distM - b.distM)
    .slice(0, 5);

  if (!ranked.length) return [];

  const offeredAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 25 * 1000).toISOString();
  const inserts = ranked.map((c) => ({
    ride_id: ride.id,
    rider_id: c.rider_id,
    batch_no: batchNo,
    distance_to_pickup_m: c.distM,
    status: 'offered',
    offered_at: offeredAt,
    expires_at: expiresAt,
  }));

  await admin.from('ride_offers').upsert(inserts, { onConflict: 'ride_id,rider_id' });
  await admin.from('ride_events').insert({
    ride_id: ride.id,
    event: `offers_dispatched_batch_${batchNo}`,
    actor_id: String(ride.passenger_id),
    meta: { count: inserts.length, radiusMeters, batchNo },
  });

  await sendFcmPushToUsers(
    admin,
    ranked.map((r) => r.rider_id),
    {
      title: 'New RIDEX Ride Request',
      body: `${ride.pickup_text} -> ${ride.drop_text}`,
      data: {
        type: 'ride_offer',
        rideId: String(ride.id),
      },
    }
  );

  return inserts;
}
