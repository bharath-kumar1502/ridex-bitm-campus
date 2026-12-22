// Safety & Moderation Edge Function:
// - Submit bidirectional 1-5 ratings (+ tags + comment), auto-flag avg < 3.5 after 5 rides
// - Submit ride incident reports
// - Trigger live SOS alert (logs alert, sets rides.has_sos=true for Admin GPS visibility, notifies guardian & security)
// - Admin moderation (suspend/unsuspend users, resolve SOS/report, view active rides)

import {
  corsHeaders,
  jsonResponse,
  createAdminClient,
  verifyRidexActor,
  formatIstClock,
} from '../_shared/rideUtils.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);

  try {
    const admin = createAdminClient();
    const { actor, errorResponse } = await verifyRidexActor(req, admin);
    if (errorResponse || !actor) return errorResponse!;

    const body = await req.json();
    const action = String(body?.action || '').trim().toLowerCase();

    // 1. RATE (bidirectional, one per direction per ride)
    if (action === 'rate') {
      const rideId = String(body?.rideId || '').trim();
      const stars = Math.round(Number(body?.stars));
      const tags = Array.isArray(body?.tags) ? body.tags.map((t: unknown) => String(t).slice(0, 40)).slice(0, 6) : [];
      const comment = String(body?.comment || '').trim().slice(0, 300);

      if (!rideId || !Number.isFinite(stars) || stars < 1 || stars > 5) {
        return jsonResponse({ ok: false, error: 'Valid rideId and 1-5 stars required.' }, 400);
      }

      const { data: ride } = await admin.from('rides').select('*').eq('id', rideId).single();
      if (!ride || ride.status !== 'completed') {
        return jsonResponse({ ok: false, error: 'Only completed rides can be rated.' }, 400);
      }

      let toUser = '';
      if (String(ride.passenger_id) === actor.ridexId && ride.rider_id) {
        toUser = String(ride.rider_id);
      } else if (String(ride.rider_id || '') === actor.ridexId) {
        toUser = String(ride.passenger_id);
      } else {
        return jsonResponse({ ok: false, error: 'Forbidden' }, 403);
      }

      const { data: ratingRow, error: rateErr } = await admin
        .from('ratings')
        .upsert(
          {
            ride_id: rideId,
            from_user: actor.ridexId,
            to_user: toUser,
            stars,
            tags,
            comment,
          },
          { onConflict: 'ride_id,from_user' }
        )
        .select('*')
        .single();

      if (rateErr) return jsonResponse({ ok: false, error: rateErr.message }, 500);

      const { data: allRatings } = await admin
        .from('ratings')
        .select('stars')
        .eq('to_user', toUser);

      const count = (allRatings || []).length;
      const avg =
        count > 0
          ? Number(
              (
                (allRatings || []).reduce((acc, r) => acc + Number(r.stars), 0) / count
              ).toFixed(2)
            )
          : 5.0;

      const flagged = count >= 5 && avg < 3.5;
      await admin
        .from('students')
        .update({
          rating_avg: avg,
          rating_count: count,
          flagged_for_review: flagged,
        })
        .eq('id', toUser);

      return jsonResponse({ ok: true, rating: ratingRow, newAvg: avg, count, flagged });
    }

    // 2. REPORT AN ISSUE
    if (action === 'report') {
      const rideId = String(body?.rideId || '').trim();
      const reason = String(body?.reason || '').trim().slice(0, 120);
      const details = String(body?.details || '').trim().slice(0, 500);
      if (!rideId || !reason) {
        return jsonResponse({ ok: false, error: 'rideId and reason required.' }, 400);
      }

      const { data: ride } = await admin.from('rides').select('*').eq('id', rideId).single();
      if (!ride) return jsonResponse({ ok: false, error: 'Ride not found.' }, 404);
      const reportedUserId =
        String(ride.passenger_id) === actor.ridexId ? ride.rider_id : ride.passenger_id;
      if (!reportedUserId) {
        return jsonResponse({ ok: false, error: 'No counterparty on this ride.' }, 400);
      }

      const { data: reportRow, error: repErr } = await admin
        .from('ride_reports')
        .insert({
          ride_id: rideId,
          reporter_id: actor.ridexId,
          reported_user_id: String(reportedUserId),
          reason,
          details,
        })
        .select('*')
        .single();

      if (repErr) return jsonResponse({ ok: false, error: repErr.message }, 500);

      await admin.from('ride_events').insert({
        ride_id: rideId,
        event: 'ride_reported',
        actor_id: actor.ridexId,
        meta: { reason },
      });

      return jsonResponse({ ok: true, report: reportRow });
    }

    // 3. TRIGGER SOS
    if (action === 'sos') {
      const rideId = String(body?.rideId || '').trim();
      const lat = Number(body?.lat);
      const lng = Number(body?.lng);
      if (!rideId) return jsonResponse({ ok: false, error: 'rideId required.' }, 400);

      const { data: ride } = await admin.from('rides').select('*').eq('id', rideId).single();
      if (!ride) return jsonResponse({ ok: false, error: 'Ride not found.' }, 404);
      if (String(ride.passenger_id) !== actor.ridexId && String(ride.rider_id || '') !== actor.ridexId) {
        return jsonResponse({ ok: false, error: 'Forbidden' }, 403);
      }

      const nowIso = new Date().toISOString();
      await admin.from('rides').update({ has_sos: true }).eq('id', rideId);

      // Persist latest coordinate into ride_locations so Admin SOS view sees it immediately
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        await admin.from('ride_locations').upsert(
          {
            ride_id: rideId,
            rider_lat: lat,
            rider_lng: lng,
            updated_at: nowIso,
          },
          { onConflict: 'ride_id' }
        );
      }

      const { data: caller } = await admin
        .from('students')
        .select('name, usn, parent_email, parent_phone')
        .eq('id', actor.ridexId)
        .single();

      let guardianNotified = false;
      const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim();
      const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim();

      if (caller?.parent_email && supabaseUrl && serviceKey) {
        const mapsUrl =
          Number.isFinite(lat) && Number.isFinite(lng)
            ? `https://maps.google.com/?q=${lat},${lng}`
            : 'BITM Ballari Route';
        const mailRes = await fetch(`${supabaseUrl}/functions/v1/send-parent-exit-email`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
          },
          body: JSON.stringify({
            studentName: caller.name,
            usn: caller.usn,
            parentEmail: caller.parent_email,
            passId: `SOS-${rideId.slice(0, 8).toUpperCase()}`,
            destination: `${ride.drop_text} • LIVE PIN: ${mapsUrl}`,
            reason: `EMERGENCY SOS ALERT — Rider: ${ride.rider_name || 'N/A'} (${ride.rider_plate || 'N/A'})`,
            exitTime: formatIstClock(nowIso),
            expectedReturn: 'Immediate Campus Security Attention',
            alertType: 'EXIT',
          }),
        }).catch(() => null);
        if (mailRes?.ok) guardianNotified = true;
      }

      const { data: alertRow } = await admin
        .from('sos_alerts')
        .insert({
          ride_id: rideId,
          triggered_by: actor.ridexId,
          lat: Number.isFinite(lat) ? lat : null,
          lng: Number.isFinite(lng) ? lng : null,
          guardian_notified: guardianNotified,
          status: 'active',
        })
        .select('*')
        .single();

      await admin.from('ride_events').insert({
        ride_id: rideId,
        event: 'sos_triggered',
        actor_id: actor.ridexId,
        lat: Number.isFinite(lat) ? lat : null,
        lng: Number.isFinite(lng) ? lng : null,
      });

      return jsonResponse({ ok: true, alert: alertRow, guardianNotified });
    }

    // 4. ADMIN ACTIONS (role === 'admin' or 'security')
    if (actor.role !== 'admin' && actor.role !== 'security') {
      return jsonResponse({ ok: false, error: 'Admin role required.' }, 403);
    }

    if (action === 'admin_action') {
      const targetAction = String(body?.targetAction || '');
      if (targetAction === 'resolve_sos') {
        const alertId = String(body?.alertId || '');
        const { data: updated } = await admin
          .from('sos_alerts')
          .update({
            status: 'resolved',
            resolved_by: actor.ridexId,
            resolved_at: new Date().toISOString(),
          })
          .eq('id', alertId)
          .select('*')
          .single();
        return jsonResponse({ ok: true, alert: updated });
      }
      if (targetAction === 'resolve_report') {
        const reportId = String(body?.reportId || '');
        const status = String(body?.status || 'reviewed');
        const { data: updated } = await admin
          .from('ride_reports')
          .update({ status })
          .eq('id', reportId)
          .select('*')
          .single();
        return jsonResponse({ ok: true, report: updated });
      }
      if (targetAction === 'suspend_user') {
        const studentId = String(body?.studentId || '');
        const hours = Number(body?.hours ?? 24);
        const suspendedUntil =
          hours > 0 ? new Date(Date.now() + hours * 60 * 60 * 1000).toISOString() : null;
        const { data: updated } = await admin
          .from('students')
          .update({ suspended_until: suspendedUntil, flagged_for_review: hours > 0 })
          .eq('id', studentId)
          .select('id, name, usn, suspended_until, flagged_for_review')
          .single();
        return jsonResponse({ ok: true, student: updated });
      }
    }

    if (action === 'admin_snapshot') {
      const [ridesRes, sosRes, reportsRes, flaggedRes] = await Promise.all([
        admin.from('rides').select('*').order('requested_at', { ascending: false }).limit(50),
        admin.from('sos_alerts').select('*').order('created_at', { ascending: false }).limit(30),
        admin.from('ride_reports').select('*').order('created_at', { ascending: false }).limit(30),
        admin
          .from('students')
          .select('id, usn, name, rating_avg, rating_count, cancel_count_24h, suspended_until, flagged_for_review')
          .or('flagged_for_review.eq.true,suspended_until.not.is.null,cancel_count_24h.gte.3')
          .limit(30),
      ]);

      // Fetch live locations ONLY for active rides that have has_sos = true
      const sosRideIds = (ridesRes.data || [])
        .filter((r) => r.has_sos && ['accepted', 'arrived', 'started'].includes(r.status))
        .map((r) => r.id);

      let sosLocations: Record<string, unknown>[] = [];
      if (sosRideIds.length > 0) {
        const { data: locRows } = await admin
          .from('ride_locations')
          .select('*')
          .in('ride_id', sosRideIds);
        sosLocations = locRows || [];
      }

      return jsonResponse({
        ok: true,
        rides: ridesRes.data || [],
        sosAlerts: sosRes.data || [],
        reports: reportsRes.data || [],
        flaggedUsers: flaggedRes.data || [],
        sosLocations,
      });
    }

    return jsonResponse({ ok: false, error: 'Unsupported safety action.' }, 400);
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : 'Safety service error.' },
      500
    );
  }
});
