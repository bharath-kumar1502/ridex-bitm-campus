import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { getCurrentGpsPosition } from '../lib/location';
import { startContinuousLocationTracker } from '../lib/backgroundTracker';
import { registerPushIfPermitted, requestRidePushAlerts } from '../lib/ridePush';

const ACTIVE_STATUSES = ['requested', 'accepted', 'arrived', 'started'];

export function useRidePool({ currentUser, addToast }) {
  const userId = currentUser?.id || '';
  const hasVehicle =
    Boolean(currentUser?.vehicleType) && currentUser.vehicleType !== 'None';

  const [activeRide, setActiveRide] = useState(null);
  const [liveRiderLocation, setLiveRiderLocation] = useState(null);
  const [incomingOffers, setIncomingOffers] = useState([]);
  const [messages, setMessages] = useState([]);
  const [history, setHistory] = useState([]);
  const [myRatingsMap, setMyRatingsMap] = useState(new Map());
  const [riderStats, setRiderStats] = useState({
    ridesGiven: Number(currentUser?.ridesGiven || 0),
    ratingAvg: Number(currentUser?.ratingAvg || 5.0),
    ratingCount: Number(currentUser?.ratingCount || 0),
    cancelCount24h: Number(currentUser?.cancelCount24h || 0),
    cancellationRate: 0,
  });
  const [isOnlineRider, setIsOnlineRider] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [loading, setLoading] = useState(false);
  const [completedSummaryRide, setCompletedSummaryRide] = useState(null);

  const lastPresenceSentRef = useRef(0);
  const lastLocationSentRef = useRef(0);
  const activeRideRef = useRef(activeRide);
  activeRideRef.current = activeRide;

  const refreshPoolState = useCallback(async () => {
    if (!supabase || !userId) return;
    try {
      const [activeRes, offersRes, histRes, ratingsRes, profileRes] = await Promise.all([
        supabase
          .from('rides')
          .select('*')
          .or(`passenger_id.eq.${userId},rider_id.eq.${userId}`)
          .in('status', ACTIVE_STATUSES)
          .order('requested_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from('ride_offers')
          .select('*, rides(*)')
          .eq('rider_id', userId)
          .eq('status', 'offered')
          .order('offered_at', { ascending: false }),
        supabase
          .from('rides')
          .select('*')
          .or(`passenger_id.eq.${userId},rider_id.eq.${userId}`)
          .in('status', ['completed', 'cancelled', 'expired'])
          .order('requested_at', { ascending: false })
          .limit(30),
        supabase
          .from('ratings')
          .select('*')
          .eq('from_user', userId),
        supabase
          .from('students')
          .select('rides_given, rating_avg, rating_count, cancel_count_24h')
          .eq('id', userId)
          .maybeSingle(),
      ]);

      const nextActive = activeRes.data || null;
      setActiveRide(nextActive);

      if (nextActive && ['accepted', 'arrived', 'started'].includes(nextActive.status)) {
        const [locRes, msgRes] = await Promise.all([
          supabase
            .from('ride_locations')
            .select('*')
            .eq('ride_id', nextActive.id)
            .maybeSingle(),
          supabase
            .from('ride_messages')
            .select('*')
            .eq('ride_id', nextActive.id)
            .order('created_at', { ascending: true }),
        ]);
        setLiveRiderLocation(locRes.data || null);
        setMessages(msgRes.data || []);
      } else {
        setLiveRiderLocation(null);
        setMessages([]);
      }

      const validOffers = (offersRes.data || []).filter(
        (o) => o.rides && o.rides.status === 'requested' && new Date(o.expires_at).getTime() > Date.now()
      );
      setIncomingOffers(validOffers);

      const pastRides = histRes.data || [];
      setHistory(pastRides);

      const rMap = new Map();
      (ratingsRes.data || []).forEach((r) => rMap.set(r.ride_id, r));
      setMyRatingsMap(rMap);

      const riderPast = pastRides.filter((r) => r.rider_id === userId);
      const riderCancelled = riderPast.filter((r) => r.cancelled_by === userId).length;
      const cancelRate =
        riderPast.length > 0 ? Math.round((riderCancelled / riderPast.length) * 100) : 0;

      setRiderStats({
        ridesGiven: Number(profileRes.data?.rides_given ?? riderPast.filter((r) => r.status === 'completed').length),
        ratingAvg: Number(profileRes.data?.rating_avg ?? 5.0),
        ratingCount: Number(profileRes.data?.rating_count ?? 0),
        cancelCount24h: Number(profileRes.data?.cancel_count_24h ?? 0),
        cancellationRate: cancelRate,
      });

      setReconnecting(false);
    } catch {
      setReconnecting(true);
    }
  }, [userId]);

  useEffect(() => {
    refreshPoolState();
  }, [refreshPoolState]);

  // Attach push listeners ONLY if already permitted AND Firebase is configured
  useEffect(() => {
    if (!userId) return;
    registerPushIfPermitted(() => {
      refreshPoolState();
    }).catch(() => {});
  }, [userId, refreshPoolState]);

  const enableRidePushAlerts = useCallback(async () => {
    try {
      const res = await requestRidePushAlerts(() => refreshPoolState());
      if (res?.ok) {
        addToast?.('Ride Alerts Enabled', 'You will receive live push notifications.', 'success');
      } else if (res?.message) {
        addToast?.('Ride Alerts', res.message, res.status === 'denied' ? 'warning' : 'info');
      }
      return res;
    } catch {
      addToast?.('Ride Alerts', 'Live updates remain active in-app.', 'info');
      return { ok: false, status: 'error' };
    }
  }, [refreshPoolState, addToast]);

  // Offers & rider inbox Realtime channel
  useEffect(() => {
    if (!supabase || !userId) return undefined;
    const channel = supabase
      .channel(`ridex-user-offers-${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ride_offers', filter: `rider_id=eq.${userId}` },
        () => {
          refreshPoolState();
        }
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setReconnecting(true);
        } else if (status === 'SUBSCRIBED') {
          setReconnecting(false);
        }
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, refreshPoolState]);

  // Per-ride Realtime channel: subscribes ONLY while ride is active, unsubscribes immediately on end
  const activeRideId = activeRide?.id || null;
  useEffect(() => {
    if (!supabase || !activeRideId) {
      setLiveRiderLocation(null);
      return undefined;
    }

    const channel = supabase
      .channel(`ridex-ride-live-${activeRideId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'rides', filter: `id=eq.${activeRideId}` },
        (payload) => {
          const next = payload.new;
          if (!next) return;
          if (ACTIVE_STATUSES.includes(next.status)) {
            setActiveRide(next);
          } else {
            setLiveRiderLocation(null);
            setActiveRide(null);
            if (next.status === 'completed' && next.passenger_id === userId) {
              setCompletedSummaryRide(next);
            }
            if (next.status === 'expired' && next.passenger_id === userId) {
              addToast?.('No Riders Available', 'Your ride request expired after 2 minutes.', 'warning');
            }
            refreshPoolState();
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ride_locations', filter: `ride_id=eq.${activeRideId}` },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            setLiveRiderLocation(null);
            return;
          }
          if (payload.new && ACTIVE_STATUSES.includes(activeRideRef.current?.status)) {
            setLiveRiderLocation(payload.new);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'ride_messages', filter: `ride_id=eq.${activeRideId}` },
        (payload) => {
          if (payload.new) {
            setMessages((prev) =>
              prev.some((m) => m.id === payload.new.id) ? prev : [...prev, payload.new]
            );
          }
        }
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setReconnecting(true);
        }
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [activeRideId, userId, addToast, refreshPoolState]);

  // Passenger server-side batch expansion & 2-min expiry driver
  useEffect(() => {
    if (!supabase || !activeRide || activeRide.status !== 'requested' || activeRide.passenger_id !== userId) {
      return undefined;
    }

    const tick = async () => {
      const { data } = await supabase.functions.invoke('ride-match-tick', {
        body: { rideId: activeRide.id },
      });
      if (data?.status === 'expired') {
        setActiveRide(null);
        refreshPoolState();
        addToast?.('Request Expired', data.message || 'No riders accepted within 2 minutes.', 'warning');
      } else if (data?.ride && data.ride.status !== 'requested') {
        setActiveRide(data.ride);
      }
    };

    const interval = setInterval(tick, 12000);
    return () => clearInterval(interval);
  }, [activeRide, userId, addToast, refreshPoolState]);

  // Rider 10s online presence foreground tracker (disabled while inside active trip, which streams 4s)
  const isAssignedActiveRider =
    Boolean(activeRide) &&
    activeRide.rider_id === userId &&
    ['accepted', 'arrived', 'started'].includes(activeRide.status);

  useEffect(() => {
    if (!supabase || !userId || !hasVehicle || !isOnlineRider || isAssignedActiveRider) {
      return undefined;
    }

    let stopFn = null;
    let mounted = true;

    const pushPresence = async ({ lat, lng }) => {
      const now = Date.now();
      if (now - lastPresenceSentRef.current < 9500) return;
      lastPresenceSentRef.current = now;
      await supabase.functions.invoke('rider-presence', {
        body: { isOnline: true, lat, lng },
      }).catch(() => {});
    };

    getCurrentGpsPosition()
      .then((pos) => {
        if (mounted && pos) {
          lastPresenceSentRef.current = 0;
          pushPresence(pos);
        }
      })
      .catch(() => {});

    startContinuousLocationTracker({
      mode: 'presence',
      onLocation: pushPresence,
      onError: () => {},
    })
      .then((stop) => {
        if (!mounted) stop?.();
        else stopFn = stop;
      })
      .catch(() => {});

    const keepAlive = setInterval(() => {
      getCurrentGpsPosition().then(pushPresence).catch(() => {});
    }, 10000);

    return () => {
      mounted = false;
      clearInterval(keepAlive);
      stopFn?.();
    };
  }, [userId, hasVehicle, isOnlineRider, isAssignedActiveRider]);

  // Active Ride 4s live location streaming (background geolocation foreground service on Android)
  useEffect(() => {
    if (!supabase || !isAssignedActiveRider || !activeRideId) return undefined;

    let stopFn = null;
    let mounted = true;

    const sendRideLoc = async ({ lat, lng, heading = null }) => {
      const now = Date.now();
      if (now - lastLocationSentRef.current < 3800) return;
      lastLocationSentRef.current = now;
      await supabase.functions
        .invoke('ride-transition', {
          body: { rideId: activeRideId, action: 'location', lat, lng, heading },
        })
        .catch(() => {});
    };

    getCurrentGpsPosition()
      .then((pos) => {
        if (mounted && pos) {
          lastLocationSentRef.current = 0;
          sendRideLoc(pos);
        }
      })
      .catch(() => {});

    startContinuousLocationTracker({
      mode: 'ride',
      onLocation: sendRideLoc,
      onError: () => {},
    })
      .then((stop) => {
        if (!mounted) stop?.();
        else stopFn = stop;
      })
      .catch(() => {});

    const heartbeat = setInterval(() => {
      getCurrentGpsPosition().then(sendRideLoc).catch(() => {});
    }, 4000);

    return () => {
      mounted = false;
      clearInterval(heartbeat);
      stopFn?.();
    };
  }, [isAssignedActiveRider, activeRideId]);

  const toggleOnlineRider = useCallback(
    async (nextOnline) => {
      if (!supabase) return false;
      if (nextOnline) {
        let pos = null;
        try {
          pos = await getCurrentGpsPosition();
        } catch (err) {
          addToast?.('GPS Required', err?.message || 'Enable GPS to go online.', 'error');
          return false;
        }
        const { data, error } = await supabase.functions.invoke('rider-presence', {
          body: { isOnline: true, lat: pos.lat, lng: pos.lng },
        });
        if (error || !data?.ok) {
          addToast?.('Cannot Go Online', data?.error || error?.message || 'Error', 'error');
          return false;
        }
        setIsOnlineRider(true);
        addToast?.('You Are Online', 'Same-gender campus requests within range will appear here.', 'success');
        return true;
      }

      setIsOnlineRider(false);
      await supabase.functions.invoke('rider-presence', { body: { isOnline: false } }).catch(() => {});
      addToast?.('You Are Offline', 'No new ride requests will be sent to you.', 'info');
      return true;
    },
    [addToast]
  );

  const requestRide = useCallback(
    async (payload) => {
      if (!supabase) return { ok: false, error: 'Online connection required.' };
      setLoading(true);
      try {
        const { data, error } = await supabase.functions.invoke('request-ride', { body: payload });
        if (error || !data?.ok) {
          const msg = data?.error || error?.message || 'Could not request ride.';
          addToast?.('Request Blocked', msg, 'error');
          return { ok: false, error: msg };
        }
        setActiveRide(data.ride);
        return { ok: true, ride: data.ride };
      } finally {
        setLoading(false);
      }
    },
    [addToast]
  );

  const respondToOffer = useCallback(
    async (rideId, decision) => {
      if (!supabase) return { ok: false };
      setLoading(true);
      try {
        let gps = {};
        if (decision === 'accept') {
          try {
            gps = await getCurrentGpsPosition();
          } catch {
            // Optional initial GPS before 4s stream starts
          }
        }
        const { data, error } = await supabase.functions.invoke('ride-respond', {
          body: { rideId, decision, lat: gps.lat, lng: gps.lng },
        });
        if (error || !data?.ok) {
          const msg = data?.error || error?.message || 'Could not respond.';
          addToast?.('Offer Update', msg, 'warning');
          refreshPoolState();
          return { ok: false, error: msg };
        }
        if (decision === 'accept' && data.ride) {
          setActiveRide(data.ride);
          setIncomingOffers([]);
          addToast?.('Ride Accepted', 'Navigate to pickup using the map below.', 'success');
        } else {
          setIncomingOffers((prev) => prev.filter((o) => o.ride_id !== rideId));
        }
        return { ok: true, ride: data.ride };
      } finally {
        setLoading(false);
      }
    },
    [addToast, refreshPoolState]
  );

  const runRideTransition = useCallback(
    async (rideId, action, extra = {}) => {
      if (!supabase) return { ok: false, error: 'Offline' };
      setLoading(true);
      try {
        let gps = {};
        if (['arrived', 'started', 'completed'].includes(action)) {
          try {
            gps = await getCurrentGpsPosition();
          } catch (err) {
            const msg = err?.message || 'GPS fix required at checkpoint.';
            addToast?.('Location Required', msg, 'error');
            return { ok: false, error: msg };
          }
        }
        const { data, error } = await supabase.functions.invoke('ride-transition', {
          body: { rideId, action, lat: gps.lat, lng: gps.lng, ...extra },
        });
        if (error || !data?.ok) {
          const msg = data?.error || error?.message || 'Transition failed.';
          addToast?.('Action Blocked', msg, 'error');
          return { ok: false, error: msg, code: data?.code, distanceM: data?.distanceM };
        }
        if (data.warningMessage) {
          addToast?.('Cancellation Notice', data.warningMessage, 'warning');
        }
        if (data.ride && ACTIVE_STATUSES.includes(data.ride.status)) {
          setActiveRide(data.ride);
        } else {
          setLiveRiderLocation(null);
          setActiveRide(null);
          if (data.ride?.status === 'completed') {
            setCompletedSummaryRide(data.ride);
          }
          refreshPoolState();
        }
        return { ok: true, ride: data.ride };
      } finally {
        setLoading(false);
      }
    },
    [addToast, refreshPoolState]
  );

  const sendChatMessage = useCallback(
    async (rideId, bodyText) => {
      if (!supabase || !userId || !bodyText.trim()) return { ok: false };
      const { error } = await supabase.from('ride_messages').insert({
        ride_id: rideId,
        sender_id: userId,
        sender_name: currentUser?.name || 'User',
        body: bodyText.trim().slice(0, 400),
      });
      if (error) {
        addToast?.('Message Error', error.message, 'error');
        return { ok: false };
      }
      return { ok: true };
    },
    [userId, currentUser?.name, addToast]
  );

  const triggerSos = useCallback(
    async (rideId) => {
      if (!supabase) return { ok: false };
      let gps = {};
      try {
        gps = await getCurrentGpsPosition();
      } catch {
        // send SOS even without fresh GPS
      }
      const { data, error } = await supabase.functions.invoke('ride-safety', {
        body: { action: 'sos', rideId, lat: gps.lat, lng: gps.lng },
      });
      if (error || !data?.ok) {
        addToast?.('SOS Error', data?.error || error?.message || 'Failed', 'error');
        return { ok: false };
      }
      addToast?.(
        'SOS Alert Sent',
        data.guardianNotified
          ? 'Campus security and your guardian have received your live coordinates.'
          : 'Campus security & admin portal alerted with your live location.',
        'error'
      );
      return { ok: true, alert: data.alert };
    },
    [addToast]
  );

  const submitRating = useCallback(
    async ({ rideId, stars, tags, comment }) => {
      if (!supabase) return { ok: false };
      const { data, error } = await supabase.functions.invoke('ride-safety', {
        body: { action: 'rate', rideId, stars, tags, comment },
      });
      if (error || !data?.ok) {
        addToast?.('Rating Error', data?.error || error?.message || 'Failed', 'error');
        return { ok: false };
      }
      addToast?.('Thanks for Rating', `Rated ${stars} stars.`, 'success');
      setCompletedSummaryRide(null);
      refreshPoolState();
      return { ok: true };
    },
    [addToast, refreshPoolState]
  );

  const submitReport = useCallback(
    async ({ rideId, reason, details }) => {
      if (!supabase) return { ok: false };
      const { data, error } = await supabase.functions.invoke('ride-safety', {
        body: { action: 'report', rideId, reason, details },
      });
      if (error || !data?.ok) {
        addToast?.('Report Failed', data?.error || error?.message || 'Failed', 'error');
        return { ok: false };
      }
      addToast?.('Issue Reported', 'BITM safety admins will review this trip.', 'info');
      return { ok: true };
    },
    [addToast]
  );

  return {
    hasVehicle,
    loading,
    reconnecting,
    activeRide,
    liveRiderLocation,
    incomingOffers,
    messages,
    history,
    myRatingsMap,
    riderStats,
    isOnlineRider,
    completedSummaryRide,
    setCompletedSummaryRide,
    refreshPoolState,
    enableRidePushAlerts,
    toggleOnlineRider,
    requestRide,
    respondToOffer,
    runRideTransition,
    sendChatMessage,
    triggerSos,
    submitRating,
    submitReport,
  };
}
