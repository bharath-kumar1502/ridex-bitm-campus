// Authoritative state machine for rides:
// accepted -> arrived (<=150m pickup) -> started (only from arrived, <=150m pickup) -> completed (<=300m drop or override)
// requested/accepted/arrived -> cancelled (with 3/5 cancellation abuse limits)
// Plus live location streaming (3s rate limit) & optional passenger onboard confirmation.

import {
  corsHeaders,
  jsonResponse,
  createAdminClient,
  verifyRidexActor,
  haversineMeters,
  formatIstClock,
  sendFcmPushToUsers,
} from '../_shared/rideUtils.ts';

async function notifyParentRideAlert(params: {
  admin: ReturnType<typeof createAdminClient>;
  ride: Record<string, unknown>;
  phase: 'START' | 'END';
}) {
  const { admin, ride, phase } = params;
  if (!ride.notify_guardian) return;

  const { data: stu } = await admin
    .from('students')
    .select('name, usn, parent_email')
    .eq('id', String(ride.passenger_id))
    .single();

  if (!stu?.parent_email) return;

  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim();
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim();
  if (!supabaseUrl || !serviceKey) return;

  const nowIso = new Date().toISOString();
  await fetch(`${supabaseUrl}/functions/v1/send-parent-exit-email`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
    },
    body: JSON.stringify({
      studentName: stu.name,
      usn: stu.usn,
      parentEmail: stu.parent_email,
      passId: `POOL-${String(ride.id).slice(0, 8).toUpperCase()}`,
      destination: ride.drop_text,
      reason: `Safe Ride Pool (${ride.rider_vehicle_type || 'Pool'} • ${ride.rider_plate || ''})`,
      exitTime: formatIstClock(String(ride.started_at || nowIso)),
      expectedReturn: phase === 'END' ? 'Arrived Safely' : 'Ride In Progress',
      alertType: phase === 'END' ? 'RETURN' : 'EXIT',
      returnTime: phase === 'END' ? formatIstClock(nowIso) : undefined,
    }),
  }).catch(() => {});
}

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
    const action = String(body?.action || '').trim().toLowerCase();
    const lat = Number(body?.lat);
    const lng = Number(body?.lng);
    const heading = body?.heading != null ? Number(body.heading) : null;

    if (!rideId || !action) {
      return jsonResponse({ ok: false, error: 'rideId and action required.' }, 400);
    }

    const { data: ride } = await admin.from('rides').select('*').eq('id', rideId).single();
    if (!ride) return jsonResponse({ ok: false, error: 'Ride not found.' }, 404);

    const isPassenger = String(ride.passenger_id) === actor.ridexId;
    const isRider = String(ride.rider_id || '') === actor.ridexId;

    // 1. LIVE LOCATION UPDATE (rider only, active ride only, rate-limited 3s)
    if (action === 'location') {
      if (!isRider) return jsonResponse({ ok: false, error: 'Forbidden' }, 403);
      if (!['accepted', 'arrived', 'started'].includes(ride.status)) {
        return jsonResponse({ ok: false, error: 'Ride is not active.' }, 409);
      }
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return jsonResponse({ ok: false, error: 'Valid coordinates required.' }, 400);
      }

      const { data: prevLoc } = await admin
        .from('ride_locations')
        .select('updated_at')
        .eq('ride_id', rideId)
        .maybeSingle();

      if (prevLoc?.updated_at && Date.now() - new Date(prevLoc.updated_at).getTime() < 2800) {
        return jsonResponse({ ok: true, throttled: true });
      }

      await admin.from('ride_locations').upsert(
        {
          ride_id: rideId,
          rider_lat: lat,
          rider_lng: lng,
          heading: Number.isFinite(heading) ? heading : null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'ride_id' }
      );
      return jsonResponse({ ok: true });
    }

    // 2. TOGGLE GUARDIAN EMAIL NOTIFY (passenger only, active ride)
    if (action === 'set_guardian_notify') {
      if (!isPassenger) return jsonResponse({ ok: false, error: 'Forbidden' }, 403);
      const notify = Boolean(body?.notifyGuardian);
      const { data: updated } = await admin
        .from('rides')
        .update({ notify_guardian: notify })
        .eq('id', rideId)
        .select('*')
        .single();
      return jsonResponse({ ok: true, ride: updated });
    }

    // 3. PASSENGER BOARDED CONFIRMATION (optional, arrived/started)
    if (action === 'boarded') {
      if (!isPassenger) return jsonResponse({ ok: false, error: 'Forbidden' }, 403);
      if (!['arrived', 'started'].includes(ride.status)) {
        return jsonResponse({ ok: false, error: 'Wait until rider arrives to confirm boarding.' }, 409);
      }
      const nowIso = new Date().toISOString();
      const { data: updated } = await admin
        .from('rides')
        .update({ boarded_confirmed_at: nowIso })
        .eq('id', rideId)
        .select('*')
        .single();
      await admin.from('ride_events').insert({
        ride_id: rideId,
        event: 'boarded_confirmed',
        actor_id: actor.ridexId,
      });
      return jsonResponse({ ok: true, ride: updated });
    }

    // Rate-limit state transition calls (2s minimum cooldown per ride)
    const { data: lastTransition } = await admin
      .from('ride_events')
      .select('created_at')
      .eq('ride_id', rideId)
      .in('event', ['ride_arrived', 'ride_started', 'ride_completed', 'ride_cancelled'])
      .order('created_at', { ascending: false })
      .limit(1);

    if (
      lastTransition?.[0]?.created_at &&
      Date.now() - new Date(lastTransition[0].created_at).getTime() < 2000
    ) {
      return jsonResponse({ ok: false, error: 'Too many transition requests. Please wait.' }, 429);
    }

    const nowIso = new Date().toISOString();

    // 4. ARRIVED (rider only, from accepted, within 150m of pickup)
    if (action === 'arrived') {
      if (!isRider) return jsonResponse({ ok: false, error: 'Only assigned rider can mark arrived.' }, 403);
      if (ride.status !== 'accepted') {
        return jsonResponse({ ok: false, error: 'Ride must be accepted before marking arrived.' }, 409);
      }
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return jsonResponse({ ok: false, error: 'You are not at the pickup point' }, 400);
      }
      const dist = haversineMeters(lat, lng, Number(ride.pickup_lat), Number(ride.pickup_lng));
      if (dist > 150) {
        return jsonResponse({ ok: false, error: 'You are not at the pickup point', distanceM: Math.round(dist) }, 400);
      }

      const { data: updated, error: updErr } = await admin
        .from('rides')
        .update({ status: 'arrived', arrived_at: nowIso })
        .eq('id', rideId)
        .eq('status', 'accepted')
        .select('*')
        .single();

      if (updErr || !updated) return jsonResponse({ ok: false, error: 'Could not mark arrived.' }, 409);

      await admin.from('ride_events').insert({
        ride_id: rideId,
        event: 'ride_arrived',
        actor_id: actor.ridexId,
        lat,
        lng,
        meta: { distanceM: Math.round(dist) },
      });

      await sendFcmPushToUsers(admin, [String(ride.passenger_id)], {
        title: 'Your rider has arrived',
        body: `${ride.rider_name} is waiting at pickup (${ride.rider_plate}).`,
        data: { type: 'ride_arrived', rideId },
      });

      return jsonResponse({ ok: true, ride: updated });
    }

    // 5. STARTED (rider only, ONLY from arrived, within 150m of pickup)
    if (action === 'started') {
      if (!isRider) return jsonResponse({ ok: false, error: 'Only assigned rider can start ride.' }, 403);
      if (ride.status !== 'arrived') {
        return jsonResponse({ ok: false, error: 'Mark arrived at pickup before starting ride.' }, 409);
      }
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return jsonResponse({ ok: false, error: 'You are not at the pickup point' }, 400);
      }
      const dist = haversineMeters(lat, lng, Number(ride.pickup_lat), Number(ride.pickup_lng));
      if (dist > 150) {
        return jsonResponse({ ok: false, error: 'You are not at the pickup point', distanceM: Math.round(dist) }, 400);
      }

      const { data: updated, error: updErr } = await admin
        .from('rides')
        .update({ status: 'started', started_at: nowIso })
        .eq('id', rideId)
        .eq('status', 'arrived')
        .select('*')
        .single();

      if (updErr || !updated) return jsonResponse({ ok: false, error: 'Could not start ride.' }, 409);

      await admin.from('ride_events').insert({
        ride_id: rideId,
        event: 'ride_started',
        actor_id: actor.ridexId,
        lat,
        lng,
        meta: { distanceM: Math.round(dist) },
      });

      await notifyParentRideAlert({ admin, ride: updated, phase: 'START' });

      await sendFcmPushToUsers(admin, [String(ride.passenger_id)], {
        title: 'Your ride has started',
        body: `Heading to ${ride.drop_text}.`,
        data: { type: 'ride_started', rideId },
      });

      return jsonResponse({ ok: true, ride: updated });
    }

    // 6. COMPLETED (rider only, from started, within 300m of drop OR explicit overrideReason)
    if (action === 'completed') {
      if (!isRider) return jsonResponse({ ok: false, error: 'Only assigned rider can end ride.' }, 403);
      if (ride.status !== 'started') {
        return jsonResponse({ ok: false, error: 'Ride must be started before completing.' }, 409);
      }
      const overrideReason = String(body?.overrideReason || '').trim();
      const dist =
        Number.isFinite(lat) && Number.isFinite(lng)
          ? haversineMeters(lat, lng, Number(ride.drop_lat), Number(ride.drop_lng))
          : Infinity;

      if (dist > 300 && !overrideReason) {
        return jsonResponse(
          {
            ok: false,
            code: 'NOT_AT_DROP',
            distanceM: Number.isFinite(dist) ? Math.round(dist) : null,
            error: 'Rider is further than 300m from destination. Provide a short reason to override.',
          },
          400
        );
      }

      const purgeAfter = new Date(Date.now() + 60 * 1000).toISOString();
      const { data: updated, error: updErr } = await admin
        .from('rides')
        .update({
          status: 'completed',
          completed_at: nowIso,
          purge_locations_after: purgeAfter,
        })
        .eq('id', rideId)
        .eq('status', 'started')
        .select('*')
        .single();

      if (updErr || !updated) return jsonResponse({ ok: false, error: 'Could not complete ride.' }, 409);

      // Increment rider rides_given count
      const { data: rRow } = await admin
        .from('students')
        .select('rides_given')
        .eq('id', String(ride.rider_id))
        .single();
      await admin
        .from('students')
        .update({ rides_given: Number(rRow?.rides_given || 0) + 1 })
        .eq('id', String(ride.rider_id));

      await admin.from('ride_events').insert({
        ride_id: rideId,
        event: 'ride_completed',
        actor_id: actor.ridexId,
        lat: Number.isFinite(lat) ? lat : null,
        lng: Number.isFinite(lng) ? lng : null,
        meta: {
          distanceM: Number.isFinite(dist) ? Math.round(dist) : null,
          overrideReason: overrideReason || null,
        },
      });

      await notifyParentRideAlert({ admin, ride: updated, phase: 'END' });

      await sendFcmPushToUsers(admin, [String(ride.passenger_id)], {
        title: 'Ride Completed',
        body: `Arrived at ${ride.drop_text}. Rate your ride!`,
        data: { type: 'ride_completed', rideId },
      });

      return jsonResponse({ ok: true, ride: updated });
    }

    // 7. CANCELLED (allowed in requested/accepted/arrived by either party with reason + 3/5 abuse counter)
    if (action === 'cancelled') {
      if (!isPassenger && !isRider && actor.role !== 'admin') {
        return jsonResponse({ ok: false, error: 'Forbidden' }, 403);
      }
      if (!['requested', 'accepted', 'arrived'].includes(ride.status)) {
        return jsonResponse({ ok: false, error: 'Cannot cancel a ride once started or ended.' }, 409);
      }

      const reason = String(body?.reason || '').trim().slice(0, 160) || 'Cancelled by user';
      const purgeAfter = new Date(Date.now() + 60 * 1000).toISOString();

      const { data: updated, error: updErr } = await admin
        .from('rides')
        .update({
          status: 'cancelled',
          cancelled_at: nowIso,
          cancelled_by: actor.ridexId,
          cancel_reason: reason,
          purge_locations_after: purgeAfter,
        })
        .eq('id', rideId)
        .in('status', ['requested', 'accepted', 'arrived'])
        .select('*')
        .single();

      if (updErr || !updated) return jsonResponse({ ok: false, error: 'Could not cancel ride.' }, 409);

      await admin
        .from('ride_offers')
        .update({ status: 'timed_out', responded_at: nowIso })
        .eq('ride_id', rideId)
        .eq('status', 'offered');

      // Count cancels in past 24h for abuse prevention
      const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { count } = await admin
        .from('rides')
        .select('id', { count: 'exact', head: true })
        .eq('cancelled_by', actor.ridexId)
        .eq('status', 'cancelled')
        .gte('cancelled_at', since24h);

      const cancelCount = Number(count || 0);
      const stuUpdate: Record<string, unknown> = { cancel_count_24h: cancelCount };
      let warningMessage = '';
      if (cancelCount >= 5) {
        stuUpdate.suspended_until = new Date(Date.now() + 60 * 60 * 1000).toISOString();
        warningMessage = '5 cancellations in 24h reached. Ride access paused for 1 hour.';
      } else if (cancelCount >= 3) {
        warningMessage = `Warning: ${cancelCount} cancellations in 24h. 5 triggers a 1-hour block.`;
      }
      await admin.from('students').update(stuUpdate).eq('id', actor.ridexId);

      await admin.from('ride_events').insert({
        ride_id: rideId,
        event: 'ride_cancelled',
        actor_id: actor.ridexId,
        meta: { reason, cancelCount },
      });

      const otherParty = isPassenger ? ride.rider_id : ride.passenger_id;
      if (otherParty) {
        await sendFcmPushToUsers(admin, [String(otherParty)], {
          title: 'Ride Cancelled',
          body: `Reason: ${reason}`,
          data: { type: 'ride_cancelled', rideId },
        });
      }

      return jsonResponse({ ok: true, ride: updated, cancelCount, warningMessage });
    }

    return jsonResponse({ ok: false, error: `Unsupported action "${action}".` }, 400);
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : 'Transition error.' },
      500
    );
  }
});
