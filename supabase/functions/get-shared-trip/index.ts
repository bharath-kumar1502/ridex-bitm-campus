// Public read-only trip tracking endpoint keyed strictly by unguessable share_token.
// Exposes live location ONLY while ride status is accepted/arrived/started, zero personal phone/email.

import { corsHeaders, jsonResponse, createAdminClient } from '../_shared/rideUtils.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST' && req.method !== 'GET') {
    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
  }

  try {
    const url = new URL(req.url);
    let token = url.searchParams.get('token')?.trim() || '';
    if (!token && req.method === 'POST') {
      const body = await req.json().catch(() => ({}));
      token = String(body?.token || '').trim();
    }

    if (!token || token.length < 16) {
      return jsonResponse({ ok: false, error: 'Valid trip share token required.' }, 400);
    }

    const admin = createAdminClient();
    const { data: ride } = await admin
      .from('rides')
      .select(
        'id, passenger_first_name, rider_name, rider_vehicle_type, rider_vehicle_model, rider_plate, pickup_lat, pickup_lng, pickup_text, drop_lat, drop_lng, drop_text, status, accepted_at, arrived_at, started_at, completed_at, cancelled_at, distance_m, duration_s'
      )
      .eq('share_token', token)
      .maybeSingle();

    if (!ride) return jsonResponse({ ok: false, error: 'Shared trip not found.' }, 404);

    const isActive = ['accepted', 'arrived', 'started'].includes(ride.status);
    let location = null;
    if (isActive) {
      const { data: locRow } = await admin
        .from('ride_locations')
        .select('rider_lat, rider_lng, heading, updated_at')
        .eq('ride_id', ride.id)
        .maybeSingle();
      location = locRow || null;
    }

    return jsonResponse({
      ok: true,
      ride,
      isActive,
      location,
    });
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : 'Shared trip error.' },
      500
    );
  }
});
