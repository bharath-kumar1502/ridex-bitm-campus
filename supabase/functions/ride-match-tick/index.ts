// Advances ride offer matching batches every 25s (5km -> 12km -> 25km),
// marks unanswered offers timed_out, and marks rides expired after 2 minutes.

import {
  corsHeaders,
  jsonResponse,
  createAdminClient,
  verifyRidexActor,
  dispatchRideOffersBatch,
  sendFcmPushToUsers,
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

    const body = await req.json();
    const rideId = String(body?.rideId || '').trim();
    if (!rideId) return jsonResponse({ ok: false, error: 'rideId required' }, 400);

    const { data: ride } = await admin
      .from('rides')
      .select('*')
      .eq('id', rideId)
      .single();

    if (!ride) return jsonResponse({ ok: false, error: 'Ride not found' }, 404);
    if (ride.passenger_id !== actor.ridexId && actor.role !== 'admin') {
      return jsonResponse({ ok: false, error: 'Forbidden' }, 403);
    }

    if (ride.status !== 'requested') {
      return jsonResponse({ ok: true, ride, status: ride.status });
    }

    const nowMs = Date.now();
    const requestedMs = new Date(ride.requested_at).getTime();
    const expiresMs = new Date(ride.expires_at).getTime();
    const elapsedSec = Math.floor((nowMs - requestedMs) / 1000);

    // Expire past 2-minute window
    if (nowMs >= expiresMs || elapsedSec >= 120) {
      await admin
        .from('ride_offers')
        .update({ status: 'timed_out', responded_at: new Date().toISOString() })
        .eq('ride_id', ride.id)
        .eq('status', 'offered');

      const { data: expiredRide } = await admin
        .from('rides')
        .update({
          status: 'expired',
          purge_locations_after: new Date(Date.now() + 60 * 1000).toISOString(),
        })
        .eq('id', ride.id)
        .eq('status', 'requested')
        .select('*')
        .maybeSingle();

      if (expiredRide) {
        await admin.from('ride_events').insert({
          ride_id: ride.id,
          event: 'ride_expired',
          actor_id: actor.ridexId,
          meta: { elapsedSec },
        });
        await sendFcmPushToUsers(admin, [String(ride.passenger_id)], {
          title: 'No Riders Available Right Now',
          body: 'Your ride request expired after 2 minutes. Tap to try again.',
          data: { type: 'ride_expired', rideId: String(ride.id) },
        });
      }

      return jsonResponse({
        ok: true,
        ride: expiredRide || { ...ride, status: 'expired' },
        status: 'expired',
        message: 'No riders accepted within 2 minutes. Please try again.',
      });
    }

    // Timeout stale individual offers past 25s
    const nowIso = new Date(nowMs).toISOString();
    await admin
      .from('ride_offers')
      .update({ status: 'timed_out', responded_at: nowIso })
      .eq('ride_id', ride.id)
      .eq('status', 'offered')
      .lte('expires_at', nowIso);

    // Check if there are still active offered riders for current batch
    const { data: liveOffers } = await admin
      .from('ride_offers')
      .select('id')
      .eq('ride_id', ride.id)
      .eq('status', 'offered');

    const nextBatch = Math.min(4, Math.floor(elapsedSec / 25) + 1);
    let dispatched = 0;
    if ((!liveOffers || liveOffers.length === 0) && nextBatch > Number(ride.search_batch || 1)) {
      const radii = [5000, 10000, 15000, 25000];
      const radiusMeters = radii[Math.min(nextBatch - 1, radii.length - 1)];
      await admin.from('rides').update({ search_batch: nextBatch }).eq('id', ride.id);
      const batchOffers = await dispatchRideOffersBatch({
        admin,
        ride,
        batchNo: nextBatch,
        radiusMeters,
      });
      dispatched = batchOffers.length;
    }

    return jsonResponse({
      ok: true,
      ride,
      status: ride.status,
      elapsedSec,
      batch: nextBatch,
      dispatched,
    });
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : 'Match tick error.' },
      500
    );
  }
});
