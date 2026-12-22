// Validates passenger, checks cancellation block & active ride limit,
// creates `rides` row, dispatches nearest 5 eligible same-gender verified riders (5km batch 1).

import {
  corsHeaders,
  jsonResponse,
  createAdminClient,
  verifyRidexActor,
  dispatchRideOffersBatch,
} from '../_shared/rideUtils.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);

  try {
    const admin = createAdminClient();
    const { actor, errorResponse } = await verifyRidexActor(req, admin);
    if (errorResponse || !actor) return errorResponse!;

    try {
      await admin.rpc('purge_expired_ride_locations');
    } catch {
      /* ignore cleanup error */
    }

    const { data: passenger } = await admin
      .from('students')
      .select('id, name, gender, phone, is_verified, rating_avg, cancel_count_24h, suspended_until')
      .eq('id', actor.ridexId)
      .single();

    if (!passenger || passenger.is_verified === false) {
      return jsonResponse({ ok: false, error: 'Verified campus profile required.' }, 403);
    }

    if (passenger.suspended_until && new Date(passenger.suspended_until).getTime() > Date.now()) {
      return jsonResponse(
        {
          ok: false,
          error: 'Ride requests temporarily paused due to recent cancellations or admin suspension.',
        },
        403
      );
    }

    // Rate-limit & prevent concurrent active rides
    const { data: activeRides } = await admin
      .from('rides')
      .select('id, status, requested_at')
      .or(`passenger_id.eq.${actor.ridexId},rider_id.eq.${actor.ridexId}`)
      .in('status', ['requested', 'accepted', 'arrived', 'started'])
      .limit(1);

    if (activeRides && activeRides.length > 0) {
      return jsonResponse(
        { ok: false, error: 'You already have an active ride.' },
        409
      );
    }

    const { data: recentReq } = await admin
      .from('rides')
      .select('requested_at')
      .eq('passenger_id', actor.ridexId)
      .order('requested_at', { ascending: false })
      .limit(1);

    if (
      recentReq?.[0]?.requested_at &&
      Date.now() - new Date(recentReq[0].requested_at).getTime() < 5000
    ) {
      return jsonResponse({ ok: false, error: 'Please wait a few seconds before requesting again.' }, 429);
    }

    const body = await req.json();
    const pickupLat = Number(body?.pickupLat);
    const pickupLng = Number(body?.pickupLng);
    const dropLat = Number(body?.dropLat);
    const dropLng = Number(body?.dropLng);
    const pickupText = String(body?.pickupText || '').trim();
    const dropText = String(body?.dropText || '').trim();
    const vehiclePrefRaw = String(body?.vehiclePref || 'any').toLowerCase();
    const vehiclePref = ['bike', 'car', 'any'].includes(vehiclePrefRaw) ? vehiclePrefRaw : 'any';
    const note = String(body?.note || '').trim().slice(0, 200);
    const distanceM = Math.max(0, Math.round(Number(body?.distanceM || 0)));
    const durationS = Math.max(0, Math.round(Number(body?.durationS || 0)));
    const notifyGuardian = Boolean(body?.notifyGuardian);
    const scheduledFor = body?.scheduledFor ? new Date(body.scheduledFor).toISOString() : null;

    if (
      !Number.isFinite(pickupLat) ||
      !Number.isFinite(pickupLng) ||
      !Number.isFinite(dropLat) ||
      !Number.isFinite(dropLng) ||
      !pickupText ||
      !dropText
    ) {
      return jsonResponse({ ok: false, error: 'Pickup and drop locations are required.' }, 400);
    }

    const firstName = String(passenger.name || 'Student').split(' ')[0];
    const expiresAt = new Date(Date.now() + 2 * 60 * 1000).toISOString();

    const { data: createdRide, error: insertErr } = await admin
      .from('rides')
      .insert({
        passenger_id: passenger.id,
        passenger_first_name: firstName,
        passenger_gender: passenger.gender === 'Female' ? 'Female' : 'Male',
        passenger_phone: '', // Kept hidden until accepted
        passenger_rating: Number(passenger.rating_avg || 5.0),
        pickup_lat: pickupLat,
        pickup_lng: pickupLng,
        pickup_text: pickupText,
        drop_lat: dropLat,
        drop_lng: dropLng,
        drop_text: dropText,
        vehicle_pref: vehiclePref,
        note,
        scheduled_for: scheduledFor,
        status: 'requested',
        distance_m: distanceM,
        duration_s: durationS,
        search_batch: 1,
        expires_at: expiresAt,
        notify_guardian: notifyGuardian,
      })
      .select('*')
      .single();

    if (insertErr || !createdRide) {
      return jsonResponse({ ok: false, error: insertErr?.message || 'Could not create ride.' }, 500);
    }

    await admin.from('ride_events').insert({
      ride_id: createdRide.id,
      event: 'ride_requested',
      actor_id: passenger.id,
      lat: pickupLat,
      lng: pickupLng,
      meta: { vehiclePref, distanceM, durationS },
    });

    const offers = await dispatchRideOffersBatch({
      admin,
      ride: createdRide,
      batchNo: 1,
      radiusMeters: 5000,
    });

    return jsonResponse({
      ok: true,
      ride: createdRide,
      offersDispatched: offers.length,
    });
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : 'Request ride error.' },
      500
    );
  }
});
