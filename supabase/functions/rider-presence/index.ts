// Updates coarse rider presence (private table, zero client SELECT) or registers FCM push token.
// Rate-limited to prevent spamming writes.

import {
  corsHeaders,
  jsonResponse,
  createAdminClient,
  verifyRidexActor,
} from '../_shared/rideUtils.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);

  try {
    const admin = createAdminClient();
    const { actor, errorResponse } = await verifyRidexActor(req, admin);
    if (errorResponse || !actor) return errorResponse!;

    const body = await req.json();
    const action = String(body?.action || 'presence');

    if (action === 'register_push') {
      const token = String(body?.token || '').trim();
      const platform = String(body?.platform || 'android').trim();
      if (!token) return jsonResponse({ ok: false, error: 'Push token required' }, 400);
      await admin.from('push_tokens').upsert(
        {
          user_id: actor.ridexId,
          token,
          platform,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,token' }
      );
      return jsonResponse({ ok: true });
    }

    // Rider online/offline coarse location presence update
    const { data: stu } = await admin
      .from('students')
      .select('id, gender, vehicle_type, is_verified, suspended_until')
      .eq('id', actor.ridexId)
      .single();

    if (!stu || stu.is_verified === false) {
      return jsonResponse({ ok: false, error: 'Only verified students can go online.' }, 403);
    }

    const isOnline = Boolean(body?.isOnline);
    if (isOnline && stu.suspended_until && new Date(stu.suspended_until).getTime() > Date.now()) {
      return jsonResponse({ ok: false, error: 'Account temporarily suspended.' }, 403);
    }

    if (isOnline && (!stu.vehicle_type || stu.vehicle_type === 'None')) {
      return jsonResponse(
        { ok: false, error: 'Register a Bike or Car in Profile to go online as a rider.' },
        400
      );
    }

    // Rate-limit online GPS presence pings (minimum 4s between writes unless toggling offline)
    const { data: existingPres } = await admin
      .from('rider_presence')
      .select('updated_at, is_online')
      .eq('rider_id', actor.ridexId)
      .maybeSingle();

    if (
      isOnline &&
      existingPres?.is_online &&
      existingPres?.updated_at &&
      Date.now() - new Date(existingPres.updated_at).getTime() < 4000
    ) {
      return jsonResponse({ ok: true, throttled: true });
    }

    const lat = Number(body?.lat);
    const lng = Number(body?.lng);

    await admin.from('rider_presence').upsert(
      {
        rider_id: actor.ridexId,
        is_online: isOnline,
        last_lat: Number.isFinite(lat) ? Number(lat.toFixed(4)) : null,
        last_lng: Number.isFinite(lng) ? Number(lng.toFixed(4)) : null,
        vehicle_type: String(stu.vehicle_type || 'Bike'),
        gender: String(stu.gender || actor.gender || 'Male'),
        is_verified: Boolean(stu.is_verified),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'rider_id' }
    );

    return jsonResponse({ ok: true, isOnline });
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : 'Presence update error.' },
      500
    );
  }
});
