// Atomic rider acceptance / decline of a ride offer.
// Enforces: verified, same-gender, not own request, no concurrent active ride,
// atomic `UPDATE rides ... WHERE status='requested'` so only 1 rider wins.

import {
  corsHeaders,
  jsonResponse,
  createAdminClient,
  verifyRidexActor,
  sendFcmPushToUsers,
} from '../_shared/rideUtils.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);

  try {
    const admin = createAdminClient();
    const { actor, errorResponse } = await verifyRidexActor(req, admin);
    if (errorResponse || !actor) return errorResponse!;

    const body = await req.json();
    const rideId = String(body?.rideId || '').trim();
    const decision = String(body?.decision || '').toLowerCase(); // 'accept' | 'decline'
    const lat = Number(body?.lat);
    const lng = Number(body?.lng);

    if (!rideId || !['accept', 'decline'].includes(decision)) {
      return jsonResponse({ ok: false, error: 'rideId and valid decision required.' }, 400);
    }

    // Decline flow
    if (decision === 'decline') {
      await admin
        .from('ride_offers')
        .update({ status: 'declined', responded_at: new Date().toISOString() })
        .eq('ride_id', rideId)
        .eq('rider_id', actor.ridexId)
        .eq('status', 'offered');

      await admin.from('ride_events').insert({
        ride_id: rideId,
        event: 'offer_declined',
        actor_id: actor.ridexId,
      });

      return jsonResponse({ ok: true, decision: 'declined' });
    }

    // Accept flow: verify rider eligibility
    const { data: rider } = await admin
      .from('students')
      .select(
        'id, name, phone, gender, is_verified, vehicle_type, vehicle_model, plate_number, helmet_note, rating_avg, suspended_until'
      )
      .eq('id', actor.ridexId)
      .single();

    if (!rider || rider.is_verified === false) {
      return jsonResponse({ ok: false, error: 'Verified campus rider account required.' }, 403);
    }
    if (rider.suspended_until && new Date(rider.suspended_until).getTime() > Date.now()) {
      return jsonResponse({ ok: false, error: 'Account temporarily suspended.' }, 403);
    }
    if (!rider.vehicle_type || rider.vehicle_type === 'None') {
      return jsonResponse({ ok: false, error: 'Vehicle registration required to accept rides.' }, 400);
    }

    // Confirm rider has no active ride
    const { data: activeAsRider } = await admin
      .from('rides')
      .select('id')
      .or(`rider_id.eq.${rider.id},passenger_id.eq.${rider.id}`)
      .in('status', ['accepted', 'arrived', 'started'])
      .limit(1);

    if (activeAsRider && activeAsRider.length > 0) {
      return jsonResponse({ ok: false, error: 'Finish your current active ride first.' }, 409);
    }

    // Confirm ride exists, isn't own request, matches gender, and rider was offered
    const { data: targetRide } = await admin
      .from('rides')
      .select('*')
      .eq('id', rideId)
      .single();

    if (!targetRide) return jsonResponse({ ok: false, error: 'Ride not found.' }, 404);
    if (String(targetRide.passenger_id) === String(rider.id)) {
      return jsonResponse({ ok: false, error: 'You cannot accept your own ride request.' }, 403);
    }

    const riderGender = String(rider.gender || 'Male').toLowerCase().startsWith('f')
      ? 'Female'
      : 'Male';
    if (targetRide.passenger_gender !== riderGender) {
      return jsonResponse({ ok: false, error: 'Same-gender policy enforced.' }, 403);
    }

    const vPref = String(targetRide.vehicle_pref || 'any').toLowerCase();
    const riderV = String(rider.vehicle_type || '').toLowerCase();
    if (vPref !== 'any' && vPref !== riderV) {
      return jsonResponse({ ok: false, error: 'Vehicle type does not match request.' }, 400);
    }

    const { data: offerRow } = await admin
      .from('ride_offers')
      .select('id, status')
      .eq('ride_id', rideId)
      .eq('rider_id', rider.id)
      .maybeSingle();

    if (!offerRow || (offerRow.status !== 'offered' && offerRow.status !== 'accepted')) {
      return jsonResponse({ ok: false, error: 'Offer is no longer active.' }, 409);
    }

    // Fetch passenger phone ONLY now upon acceptance
    const { data: passengerRow } = await admin
      .from('students')
      .select('phone')
      .eq('id', targetRide.passenger_id)
      .single();

    const plateMatch = String(rider.vehicle_model || '').match(/\(([^)]+)\)/);
    const derivedPlate = String(rider.plate_number || plateMatch?.[1] || 'BITM-POOL').trim();
    const nowIso = new Date().toISOString();

    // ATOMIC conditional update: only ONE concurrent rider can transition requested -> accepted
    const { data: wonRide, error: winErr } = await admin
      .from('rides')
      .update({
        status: 'accepted',
        rider_id: rider.id,
        rider_name: rider.name,
        rider_phone: rider.phone || '',
        rider_vehicle_type: rider.vehicle_type,
        rider_vehicle_model: rider.vehicle_model || `${rider.vehicle_type} Pool`,
        rider_plate: derivedPlate,
        rider_helmet_note: rider.helmet_note || 'Extra helmet available',
        rider_rating: Number(rider.rating_avg || 5.0),
        passenger_phone: String(passengerRow?.phone || ''),
        accepted_at: nowIso,
      })
      .eq('id', rideId)
      .eq('status', 'requested')
      .select('*')
      .maybeSingle();

    if (winErr || !wonRide) {
      await admin
        .from('ride_offers')
        .update({ status: 'timed_out', responded_at: nowIso })
        .eq('ride_id', rideId)
        .eq('rider_id', rider.id)
        .eq('status', 'offered');
      return jsonResponse({ ok: false, error: 'Ride already taken' }, 409);
    }

    // Update offers & initialize ephemeral live location row
    await Promise.all([
      admin
        .from('ride_offers')
        .update({ status: 'accepted', responded_at: nowIso })
        .eq('ride_id', rideId)
        .eq('rider_id', rider.id),
      admin
        .from('ride_offers')
        .update({ status: 'timed_out', responded_at: nowIso })
        .eq('ride_id', rideId)
        .neq('rider_id', rider.id)
        .eq('status', 'offered'),
      Number.isFinite(lat) && Number.isFinite(lng)
        ? admin.from('ride_locations').upsert(
            {
              ride_id: rideId,
              rider_lat: lat,
              rider_lng: lng,
              updated_at: nowIso,
            },
            { onConflict: 'ride_id' }
          )
        : Promise.resolve(),
      admin.from('ride_events').insert({
        ride_id: rideId,
        event: 'ride_accepted',
        actor_id: rider.id,
        lat: Number.isFinite(lat) ? lat : null,
        lng: Number.isFinite(lng) ? lng : null,
      }),
    ]);

    await sendFcmPushToUsers(admin, [String(wonRide.passenger_id)], {
      title: 'Rider On The Way',
      body: `${rider.name} accepted your ride (${rider.vehicle_type} • ${derivedPlate}).`,
      data: { type: 'ride_accepted', rideId: String(wonRide.id) },
    });

    return jsonResponse({ ok: true, ride: wonRide });
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : 'Respond error.' },
      500
    );
  }
});
