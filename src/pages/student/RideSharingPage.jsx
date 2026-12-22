import React, { useState, useMemo, useCallback, useEffect, Suspense, lazy } from 'react';
import {
  Car,
  Bike,
  Phone,
  MessageSquare,
  Route,
  Lock,
  Crosshair,
  ArrowUpDown,
  Loader2,
  CheckCircle2,
  Star,
  Share2,
  AlertTriangle,
  ShieldAlert,
  Clock,
  RefreshCw,
  Mail,
  Bell,
  ExternalLink,
  Navigation,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  BALLARI_PLACES,
  BITM_CAMPUS_DEFAULT_DEST,
  BITM_CAMPUS_COORDS,
  buildGoogleMapsDirectionsUrl,
  estimateTravelMins,
  haversineKm,
} from '../../data/ballariLocations';
import {
  acquireTwoPhaseGpsPosition,
  getCachedGpsPosition,
  resolveBallariGpsContext,
} from '../../lib/location';
import { markRidePoolPerf } from '../../lib/mapPerf';
import { getRidePushStatus } from '../../lib/ridePush';
import { useRidePool } from '../../hooks/useRidePool';
import PlaceAutocompleteInput from '../../components/PlaceAutocompleteInput';
import CompletedRatingModal from '../../components/ride/CompletedRatingModal';
import InRideChatModal from '../../components/ride/InRideChatModal';
const MapView = lazy(() => import('../../components/MapView'));
import {
  formatDateShort,
  formatTime,
  getInitials,
} from '../../utils/formatters';
import {
  ResponsiveSheet,
  SegmentedControl,
  Chip,
  StatusBadge,
  Stat,
  Button,
  IconButton,
  Skeleton,
  Modal,
} from '../../components/ui';

const STATUS_TONES = {
  requested: 'warning',
  accepted: 'accent',
  arrived: 'info',
  started: 'success',
  completed: 'success',
  cancelled: 'neutral',
  expired: 'danger',
};

const CANCEL_REASONS = [
  'Plans changed',
  'Rider taking too long',
  'Entered wrong pickup point',
  'Found alternative transport',
];

export default function RideSharingPage({ isVisible = true }) {
  const { currentUser, activeRole, addToast } = useApp();

  useEffect(() => {
    markRidePoolPerf('ridepool-mount');
  }, []);

  const {
    hasVehicle,
    loading: actionLoading,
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
  } = useRidePool({ currentUser, addToast });

  const [tab, setTab] = useState('request'); // 'request' | 'drive' | 'activity'
  const [pickTarget, setPickTarget] = useState('source');
  const [pickupPin, setPickupPin] = useState(null);
  const [dropPin, setDropPin] = useState({
    coords: BITM_CAMPUS_COORDS,
    label: BITM_CAMPUS_DEFAULT_DEST,
  });
  const [routeStats, setRouteStats] = useState(null);
  const [routingLoading, setRoutingLoading] = useState(false);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsContext, setGpsContext] = useState(null);
  const [gpsError, setGpsError] = useState('');
  const [sheetSnapTick, setSheetSnapTick] = useState(0);
  const [routeRetryToken, setRouteRetryToken] = useState(0);

  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduledAt, setScheduledAt] = useState('');
  const [notifyGuardianDefault, setNotifyGuardianDefault] = useState(false);

  const [reqForm, setReqForm] = useState({
    source: '',
    destination: BITM_CAMPUS_DEFAULT_DEST,
    vehiclePreference: 'any',
    note: '',
  });

  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [chatOpen, setChatOpen] = useState(false);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState(CANCEL_REASONS[0]);
  const [overrideDropOpen, setOverrideDropOpen] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [pushPromptAvailable, setPushPromptAvailable] = useState(false);

  useEffect(() => {
    getRidePushStatus()
      .then((s) => setPushPromptAvailable(s.permission === 'prompt'))
      .catch(() => setPushPromptAvailable(false));
  }, []);

  // Live 1s clock for searching elapsed timer & 25s offer countdowns
  useEffect(() => {
    const needsTick =
      activeRide?.status === 'requested' || (incomingOffers && incomingOffers.length > 0);
    if (!needsTick) return undefined;
    const t = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, [activeRide?.status, incomingOffers]);

  const userGender = currentUser.gender || 'Male';
  const isFemale = userGender === 'Female';
  const isPassengerOfActive = activeRide && activeRide.passenger_id === currentUser.id;
  const isRiderOfActive = activeRide && activeRide.rider_id === currentUser.id;

  // Strict privacy: passenger NEVER sees rider coords before acceptance
  const mapPreviewRequest = useMemo(() => {
    if (!activeRide) return null;
    const allowLiveRider =
      ['accepted', 'arrived', 'started'].includes(activeRide.status) &&
      liveRiderLocation &&
      Number.isFinite(Number(liveRiderLocation.rider_lat)) &&
      Number.isFinite(Number(liveRiderLocation.rider_lng));

    return {
      id: activeRide.id,
      status: activeRide.status,
      pickupLat: activeRide.pickup_lat,
      pickupLng: activeRide.pickup_lng,
      pickupLabel: activeRide.pickup_text,
      destLat: activeRide.drop_lat,
      destLng: activeRide.drop_lng,
      destLabel: activeRide.drop_text,
      riderLat: allowLiveRider ? Number(liveRiderLocation.rider_lat) : null,
      riderLng: allowLiveRider ? Number(liveRiderLocation.rider_lng) : null,
      riderHeading:
        allowLiveRider && Number.isFinite(Number(liveRiderLocation.heading))
          ? Number(liveRiderLocation.heading)
          : null,
      rider_name: activeRide.rider_name,
      acceptedBy: allowLiveRider
        ? {
            riderName: activeRide.rider_name,
            vehicleType: activeRide.rider_vehicle_type,
          }
        : null,
    };
  }, [activeRide, liveRiderLocation]);

  const handlePinDrop = useCallback((target, { coords, label, advance }) => {
    if (target === 'source') {
      setPickupPin({ coords, label });
      setGpsContext(null);
      setGpsError('');
      setReqForm((prev) => ({ ...prev, source: label }));
      if (advance) setPickTarget('destination');
    } else {
      setDropPin({ coords, label });
      setReqForm((prev) => ({ ...prev, destination: label }));
    }
  }, []);

  const handleClearPins = useCallback(() => {
    setPickupPin(null);
    setDropPin(null);
    setGpsContext(null);
    setGpsError('');
    setPickTarget('source');
    setReqForm((prev) => ({ ...prev, source: '', destination: '' }));
  }, []);

  const handleUseCurrentGps = useCallback(async () => {
    setGpsLoading(true);
    setGpsError('');

    const cached = getCachedGpsPosition();
    if (cached) {
      setPickupPin({ coords: [cached.lat, cached.lng], label: 'Using cached GPS location...' });
    }

    const applyGpsCoords = async (pos, { advanceTarget = false } = {}) => {
      const ctx = await resolveBallariGpsContext(pos.lat, pos.lng, pos.accuracy);
      setGpsContext(ctx);
      setPickupPin({ coords: ctx.coords, label: ctx.displayLabel });
      if (advanceTarget) setPickTarget('destination');
      setReqForm((prev) => ({ ...prev, source: ctx.displayLabel }));
    };

    try {
      const finalPos = await acquireTwoPhaseGpsPosition({
        onCoarseFix: (coarse) => {
          applyGpsCoords(coarse, { advanceTarget: true }).catch(() => {});
        },
        onRefinedFix: (fine) => {
          applyGpsCoords(fine, { advanceTarget: false }).catch(() => {});
        },
      });
      await applyGpsCoords(finalPos, { advanceTarget: true });
    } catch (err) {
      setGpsError(err?.message || 'Unable to acquire GPS fix.');
    } finally {
      setGpsLoading(false);
    }
  }, []);

  const handleSwapEndpoints = useCallback(() => {
    const oldPickup = pickupPin;
    const oldDrop = dropPin;
    setPickupPin(oldDrop);
    setDropPin(oldPickup);
    setGpsContext(null);
    setGpsError('');
    setReqForm((prev) => ({
      ...prev,
      source: prev.destination,
      destination: prev.source,
    }));
  }, [pickupPin, dropPin]);

  const handleSelectPickupSuggestion = useCallback((place) => {
    setPickupPin({ coords: [place.lat, place.lng], label: place.name });
    setGpsContext(null);
    setGpsError('');
    setReqForm((prev) => ({ ...prev, source: place.name }));
    setPickTarget('destination');
  }, []);

  const handleSelectDestinationSuggestion = useCallback((place) => {
    setDropPin({ coords: [place.lat, place.lng], label: place.name });
    setReqForm((prev) => ({ ...prev, destination: place.name }));
  }, []);

  const handleQuickPickupSelect = useCallback((place) => {
    setPickupPin({ coords: place.coords, label: place.name });
    setGpsContext(null);
    setGpsError('');
    setReqForm((prev) => ({ ...prev, source: place.name }));
    setPickTarget('destination');
  }, []);

  const handleRequestSubmit = async (e) => {
    e.preventDefault();
    if (!pickupPin?.coords || !dropPin?.coords || !reqForm.source.trim() || !reqForm.destination.trim()) {
      addToast?.('Locations Needed', 'Select both pickup and drop locations.', 'warning');
      return;
    }

    const distanceM = routeStats?.leg2?.km
      ? Math.round(routeStats.leg2.km * 1000)
      : Math.round(haversineKm(pickupPin.coords, dropPin.coords) * 1220);
    const durationS = routeStats?.leg2?.mins
      ? Math.round(routeStats.leg2.mins * 60)
      : estimateTravelMins(distanceM / 1000, reqForm.vehiclePreference === 'bike' ? 'Bike' : 'Car') * 60;

    await requestRide({
      pickupLat: pickupPin.coords[0],
      pickupLng: pickupPin.coords[1],
      pickupText: reqForm.source.trim(),
      dropLat: dropPin.coords[0],
      dropLng: dropPin.coords[1],
      dropText: reqForm.destination.trim(),
      vehiclePref: reqForm.vehiclePreference,
      note: reqForm.note,
      distanceM,
      durationS,
      notifyGuardian: notifyGuardianDefault,
      scheduledFor: scheduleEnabled && scheduledAt ? new Date(scheduledAt).toISOString() : null,
    });
  };

  const handleEndRideAttempt = async () => {
    const res = await runRideTransition(activeRide.id, 'completed');
    if (res?.code === 'NOT_AT_DROP') {
      setOverrideDropOpen(true);
    }
  };

  const handleConfirmCancel = async (e) => {
    e.preventDefault();
    if (!activeRide) return;
    await runRideTransition(activeRide.id, 'cancelled', { reason: cancelReason });
    setCancelModalOpen(false);
  };

  const handleShareTrip = async () => {
    if (!activeRide?.share_token) return;
    const shareUrl = `${window.location.origin}${window.location.pathname}?trip=${activeRide.share_token}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      addToast?.('Trip Link Copied', 'Read-only live trip link copied to clipboard.', 'success');
    } catch {
      addToast?.('Live Trip Link', shareUrl, 'info');
    }
  };

  const handleSheetSnapChange = useCallback(() => {
    setSheetSnapTick((t) => t + 1);
  }, []);

  const navTabs = useMemo(() => {
    const items = [
      { value: 'request', label: 'Request' },
      { value: 'drive', label: incomingOffers.length > 0 ? `Drive (${incomingOffers.length})` : 'Drive' },
      { value: 'activity', label: 'Activity' },
    ];
    return items;
  }, [incomingOffers.length]);

  const sheetHeader = (
    <div className="space-y-2.5">
      {reconnecting && (
        <div className="flex items-center justify-between gap-2 rounded-control bg-status-warning-tint px-3 py-2 text-[12px] text-status-warning-fg">
          <span>Connection interrupted. Reconnecting...</span>
          <button type="button" onClick={refreshPoolState} className="font-semibold underline">
            Retry
          </button>
        </div>
      )}

      {!activeRide ? (
        <div className="flex min-w-0 items-center justify-between gap-2">
          <p className="text-[14px] font-semibold text-ink-primary">
            Ride Pool · {isFemale ? 'Girls Only' : 'Boys Only'}
          </p>
          <StatusBadge label="Verified only" tone="success" dot={false} />
        </div>
      ) : (
        <div className="flex min-w-0 items-center justify-between gap-2">
          <p className="text-[14px] font-semibold text-ink-primary">
            {isPassengerOfActive ? 'Your Campus Ride' : 'Assigned Pickup'}
          </p>
          <StatusBadge
            label={String(activeRide.status || '').toUpperCase()}
            tone={STATUS_TONES[activeRide.status] || 'neutral'}
          />
        </div>
      )}

      {!activeRide && (
        <SegmentedControl
          ariaLabel="Ride pool views"
          options={navTabs}
          value={tab}
          onChange={(nextTab) => {
            setTab(nextTab);
            setSheetSnapTick((t) => t + 1);
          }}
          fullWidth
        />
      )}

      {!activeRide && tab === 'request' && (
        <div className="space-y-1.5">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <SegmentedControl
              ariaLabel="Map pin placement target"
              value={pickTarget}
              onChange={setPickTarget}
              options={[
                { value: 'source', label: 'Pickup' },
                { value: 'destination', label: 'Drop' },
              ]}
              className="flex-1"
            />
            {(pickupPin || dropPin) && (
              <Button variant="ghost" size="sm" onClick={handleClearPins}>
                Clear
              </Button>
            )}
          </div>

          {routingLoading && !routeStats ? (
            <Skeleton className="h-4 w-36" />
          ) : routeStats ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Stat
                inline
                icon={Route}
                tone="accent"
                value={`${routeStats.km} km - ${routeStats.mins} min`}
                label={routeStats.fallback ? 'approx' : 'Free campus pool'}
              />
              {routeStats.fallback && (
                <button
                  type="button"
                  onClick={() => setRouteRetryToken((n) => n + 1)}
                  className="text-[12px] font-medium text-accent hover:underline"
                >
                  Retry route
                </button>
              )}
            </div>
          ) : null}

          {pickupPin?.coords && dropPin?.coords && (
            <a
              href={buildGoogleMapsDirectionsUrl(
                reqForm.source,
                reqForm.destination,
                reqForm.vehiclePreference === 'bike' ? 'Bike' : 'Car',
                pickupPin.coords,
                dropPin.coords
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[12px] font-medium text-accent hover:underline"
            >
              <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
              Open route in Google Maps
            </a>
          )}
        </div>
      )}
    </div>
  );

  const sheetFooter =
    !activeRide && tab === 'request' && activeRole === 'student' ? (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 text-[12px] text-ink-tertiary">
          <span className="inline-flex items-center gap-1.5 truncate">
            <Lock className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            Riders see pickup only when offered
          </span>
          <span className="shrink-0 font-mono text-status-success-fg">FREE</span>
        </div>
        <Button
          type="submit"
          form="ridex-request-form"
          variant="primary"
          size="cta"
          fullWidth
          disabled={actionLoading || !reqForm.source.trim() || !reqForm.destination.trim()}
        >
          {actionLoading ? (
            <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
          ) : null}
          Request ride
        </Button>
      </div>
    ) : null;

  // Elapsed searching seconds
  const searchElapsedSec =
    activeRide?.status === 'requested'
      ? Math.max(0, nowSec - Math.floor(new Date(activeRide.requested_at).getTime() / 1000))
      : 0;
  const searchElapsedFormatted = `${String(Math.floor(searchElapsedSec / 60)).padStart(
    2,
    '0'
  )}:${String(searchElapsedSec % 60).padStart(2, '0')}`;

  return (
    <div className="flex w-full max-w-full min-w-0 flex-col lg:h-[calc(100dvh-56px)] lg:flex-row lg:overflow-hidden">
      {/* Live MapLibre Map Pane (created on mount and removed on unmount) */}
      <div className="w-full min-w-0 lg:h-full lg:flex-1">
        <Suspense
          fallback={
            <div className="flex h-[38dvh] min-h-[240px] w-full items-center justify-center bg-canvas lg:h-full">
              <Skeleton className="h-full w-full rounded-none" />
            </div>
          }
        >
          <MapView
            pickupPin={!activeRide && tab === 'request' ? pickupPin : null}
            dropPin={!activeRide && tab === 'request' ? dropPin : null}
            pickTarget={pickTarget}
            canDropPin={!activeRide && tab === 'request'}
            onPinDrop={handlePinDrop}
            previewRequest={mapPreviewRequest}
            onRouteStatsChange={setRouteStats}
            onRoutingLoadingChange={setRoutingLoading}
            layoutSignal={sheetSnapTick}
            routeRetryToken={routeRetryToken}
            className="h-[38dvh] min-h-[240px] lg:h-full"
          />
        </Suspense>
      </div>

      <ResponsiveSheet
        header={sheetHeader}
        footer={sheetFooter}
        onSnapChange={handleSheetSnapChange}
      >
        {/* ==============================================================
            ACTIVE RIDE FLOWS (PASSENGER OR RIDER)
           ============================================================== */}
        {activeRide ? (
          isPassengerOfActive && activeRide.status === 'requested' ? (
            /* 5b. SEARCHING STATE (zero rider positions exposed) */
            <div className="space-y-4 py-2">
              <div className="rounded-control bg-raised p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-accent" />
                    <p className="text-[15px] font-semibold text-ink-primary">Finding a rider...</p>
                  </div>
                  <span className="font-mono text-[13px] font-medium text-ink-secondary tabular-nums">
                    {searchElapsedFormatted}
                  </span>
                </div>
                <p className="mt-2 text-[13px] text-ink-secondary">
                  Matching nearest verified {isFemale ? 'girls' : 'boys'} riders around pickup (batch{' '}
                  <span className="font-mono">{activeRide.search_batch || 1}</span> · expires at 02:00).
                </p>
              </div>

              <div className="divide-y divide-divider border-t border-divider text-[13px]">
                <div className="flex justify-between gap-3 py-2.5">
                  <span className="text-ink-secondary">Pickup</span>
                  <span className="truncate font-medium text-ink-primary">{activeRide.pickup_text}</span>
                </div>
                <div className="flex justify-between gap-3 py-2.5">
                  <span className="text-ink-secondary">Drop</span>
                  <span className="truncate font-medium text-ink-primary">{activeRide.drop_text}</span>
                </div>
                <div className="flex justify-between gap-3 py-2.5">
                  <span className="text-ink-secondary">Pool</span>
                  <span className="font-mono text-status-success-fg">Free campus pool</span>
                </div>
              </div>

              {pushPromptAvailable && (
                <div className="flex items-center justify-between gap-3 rounded-control bg-raised px-3.5 py-2.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <Bell className="h-4 w-4 shrink-0 text-accent" strokeWidth={1.75} />
                    <p className="text-[12px] text-ink-secondary">
                      Allow notifications for rider arrival alerts.
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={async () => {
                      await enableRidePushAlerts();
                      setPushPromptAvailable(false);
                    }}
                  >
                    Allow
                  </Button>
                </div>
              )}

              <Button
                variant="danger"
                size="cta"
                fullWidth
                onClick={() => setCancelModalOpen(true)}
              >
                Cancel request
              </Button>
            </div>
          ) : isPassengerOfActive ? (
            /* 5c-5e. PASSENGER ACCEPTED / ARRIVED / STARTED */
            <div className="space-y-4">
              {activeRide.status === 'arrived' && (
                <div className="flex flex-col gap-2 rounded-control bg-status-success-tint px-3.5 py-3 text-status-success-fg">
                  <p className="text-[14px] font-semibold">Your rider has arrived.</p>
                  {!activeRide.boarded_confirmed_at && (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => runRideTransition(activeRide.id, 'boarded')}
                    >
                      <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />
                      Confirm I'm on board
                    </Button>
                  )}
                </div>
              )}

              {/* Rider Card */}
              <div className="space-y-2.5 rounded-control bg-raised p-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface font-mono text-[13px] font-semibold text-ink-primary">
                      {getInitials(activeRide.rider_name || 'R')}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-semibold text-ink-primary">
                        {activeRide.rider_name}
                      </p>
                      <p className="flex items-center gap-1.5 text-[12px] text-ink-secondary">
                        <Star className="h-3.5 w-3.5 fill-status-warning text-status-warning" strokeWidth={1.75} />
                        <span className="font-mono tabular-nums">
                          {Number(activeRide.rider_rating || 5.0).toFixed(1)}
                        </span>
                        <span>· {activeRide.rider_vehicle_model}</span>
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-[13px] font-semibold text-ink-primary tabular-nums">
                      {activeRide.rider_plate || 'BITM'}
                    </p>
                    <p className="text-[11px] text-ink-tertiary">{activeRide.rider_helmet_note}</p>
                  </div>
                </div>
                <p className="border-t border-divider pt-2 text-[12px] font-medium text-ink-secondary">
                  Check the plate before you get on
                </p>
              </div>

              {/* Live ETA Strip */}
              {routeStats && (
                <div className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="text-ink-secondary">
                    {activeRide.status === 'started' ? 'Trip ETA' : 'Pickup ETA'}
                  </span>
                  <span className="font-mono font-semibold text-accent tabular-nums">
                    {activeRide.status === 'started'
                      ? `${routeStats.leg2?.km ?? routeStats.km} km · ${routeStats.leg2?.mins ?? routeStats.mins} min`
                      : `${routeStats.leg1?.km ?? routeStats.km} km · ${routeStats.leg1?.mins ?? routeStats.mins} min`}
                  </span>
                </div>
              )}

              {/* Call & Message Shortcuts + External Route */}
              <div className="grid grid-cols-2 gap-2">
                <a
                  href={activeRide.rider_phone ? `tel:${activeRide.rider_phone}` : undefined}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-control border border-subtle bg-surface text-[13px] font-medium text-ink-primary hover-surface"
                >
                  <Phone className="h-4 w-4 text-accent" strokeWidth={1.75} />
                  Call rider
                </a>
                <Button variant="secondary" onClick={() => setChatOpen(true)}>
                  <MessageSquare className="h-4 w-4 text-accent" strokeWidth={1.75} />
                  Message
                </Button>
              </div>

              <a
                href={buildGoogleMapsDirectionsUrl(
                  activeRide.pickup_text,
                  activeRide.drop_text,
                  activeRide.rider_vehicle_type === 'Bike' ? 'Bike' : 'Car',
                  [activeRide.pickup_lat, activeRide.pickup_lng],
                  [activeRide.drop_lat, activeRide.drop_lng]
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-control border border-subtle bg-surface px-3 text-[13px] font-medium text-ink-primary hover-surface"
              >
                <ExternalLink className="h-4 w-4 text-accent" strokeWidth={1.75} />
                Open route in Google Maps
              </a>

              {/* Share Trip + Guardian Email Toggle */}
              <div className="divide-y divide-divider border-t border-divider text-[13px]">
                <div className="flex items-center justify-between gap-2 py-2.5">
                  <span className="flex items-center gap-2 text-ink-secondary">
                    <Mail className="h-4 w-4 text-ink-tertiary" strokeWidth={1.75} />
                    Notify guardian by email
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(activeRide.notify_guardian)}
                    onClick={() =>
                      runRideTransition(activeRide.id, 'set_guardian_notify', {
                        notifyGuardian: !activeRide.notify_guardian,
                      })
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                      activeRide.notify_guardian ? 'bg-accent' : 'border border-subtle bg-raised'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-accent-fg transition-transform ${
                        activeRide.notify_guardian ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 py-2.5">
                  <button
                    type="button"
                    onClick={handleShareTrip}
                    className="flex items-center gap-2 font-medium text-accent hover:underline"
                  >
                    <Share2 className="h-4 w-4" strokeWidth={1.75} />
                    Share live trip
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerSos(activeRide.id)}
                    className="inline-flex items-center gap-1.5 rounded-control bg-status-danger-tint px-3 py-1.5 text-[12px] font-semibold text-status-danger-fg"
                  >
                    <ShieldAlert className="h-4 w-4" strokeWidth={1.75} />
                    SOS
                  </button>
                </div>
              </div>

              {['accepted', 'arrived'].includes(activeRide.status) && (
                <Button
                  variant="danger"
                  fullWidth
                  onClick={() => setCancelModalOpen(true)}
                >
                  Cancel ride
                </Button>
              )}
            </div>
          ) : isRiderOfActive ? (
            /* 6c-6d. RIDER ASSIGNED TRIP FLOW */
            <div className="space-y-4">
              <div className="rounded-control bg-raised p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[14px] font-semibold text-ink-primary">
                    {activeRide.passenger_first_name}
                  </p>
                  <span className="inline-flex items-center gap-1 font-mono text-[12px] text-ink-secondary tabular-nums">
                    <Star className="h-3.5 w-3.5 fill-status-warning text-status-warning" strokeWidth={1.75} />
                    {Number(activeRide.passenger_rating || 5.0).toFixed(1)}
                  </span>
                </div>
                <p className="text-[13px] text-ink-secondary">
                  {activeRide.pickup_text} → {activeRide.drop_text}
                </p>
                {activeRide.note && (
                  <p className="text-[12px] text-ink-tertiary">Note: {activeRide.note}</p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <a
                  href={activeRide.passenger_phone ? `tel:${activeRide.passenger_phone}` : undefined}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-control border border-subtle bg-surface text-[13px] font-medium text-ink-primary hover-surface"
                >
                  <Phone className="h-4 w-4 text-accent" strokeWidth={1.75} />
                  Call passenger
                </a>
                <Button variant="secondary" onClick={() => setChatOpen(true)}>
                  <MessageSquare className="h-4 w-4 text-accent" strokeWidth={1.75} />
                  Message
                </Button>
              </div>

              <a
                href={buildGoogleMapsDirectionsUrl(
                  '',
                  activeRide.status === 'started' ? activeRide.drop_text : activeRide.pickup_text,
                  activeRide.rider_vehicle_type === 'Bike' ? 'Bike' : 'Car',
                  liveRiderLocation?.rider_lat && liveRiderLocation?.rider_lng
                    ? [liveRiderLocation.rider_lat, liveRiderLocation.rider_lng]
                    : null,
                  activeRide.status === 'started'
                    ? [activeRide.drop_lat, activeRide.drop_lng]
                    : [activeRide.pickup_lat, activeRide.pickup_lng]
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-control border border-subtle bg-surface px-3 text-[13px] font-medium text-ink-primary hover-surface"
              >
                <Navigation className="h-4 w-4 text-accent" strokeWidth={1.75} />
                {activeRide.status === 'started' ? 'Navigate to drop' : 'Navigate to pickup'}
              </a>

              {/* Single Primary Action per Stage */}
              {activeRide.status === 'accepted' && (
                <Button
                  variant="primary"
                  size="cta"
                  fullWidth
                  disabled={actionLoading}
                  onClick={() => runRideTransition(activeRide.id, 'arrived')}
                >
                  I've arrived
                </Button>
              )}

              {activeRide.status === 'arrived' && (
                <Button
                  variant="primary"
                  size="cta"
                  fullWidth
                  disabled={actionLoading}
                  onClick={() => runRideTransition(activeRide.id, 'started')}
                >
                  Start ride
                </Button>
              )}

              {activeRide.status === 'started' && (
                <Button
                  variant="primary"
                  size="cta"
                  fullWidth
                  disabled={actionLoading}
                  onClick={handleEndRideAttempt}
                >
                  End ride
                </Button>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                {['accepted', 'arrived'].includes(activeRide.status) ? (
                  <button
                    type="button"
                    onClick={() => setCancelModalOpen(true)}
                    className="text-[13px] font-medium text-status-danger-fg"
                  >
                    Cancel pickup
                  </button>
                ) : (
                  <span className="text-[12px] text-ink-tertiary">Live location active (4s)</span>
                )}
                <button
                  type="button"
                  onClick={() => triggerSos(activeRide.id)}
                  className="inline-flex items-center gap-1.5 rounded-control bg-status-danger-tint px-3 py-1.5 text-[12px] font-semibold text-status-danger-fg"
                >
                  <ShieldAlert className="h-4 w-4" strokeWidth={1.75} />
                  SOS
                </button>
              </div>
            </div>
          ) : null
        ) : (
          <>
            {/* ==============================================================
                TAB 1: PASSENGER REQUEST FORM (5a)
               ============================================================== */}
            {tab === 'request' && activeRole === 'student' && (
              <form
                id="ridex-request-form"
                onSubmit={handleRequestSubmit}
                className="min-w-0 space-y-3.5"
              >
                <div className="rounded-xl border border-subtle bg-canvas p-2">
                  <div className="flex min-w-0 items-stretch gap-2.5">
                    <div className="flex flex-col items-center py-3.5" aria-hidden="true">
                      <span className="h-2.5 w-2.5 rounded-full bg-accent" />
                      <span className="my-1 w-[1px] flex-1 bg-divider" />
                      <span className="h-2.5 w-2.5 rounded-full bg-ink-primary" />
                    </div>

                    <div className="min-w-0 flex-1 divide-y divide-divider">
                      <div className="pb-1">
                        <PlaceAutocompleteInput
                          ariaLabel="Pickup location"
                          placeholder="Pickup location"
                          required
                          value={reqForm.source}
                          onFocus={() => setPickTarget('source')}
                          onChange={(nextSource) => {
                            setGpsContext(null);
                            setReqForm((prev) => ({ ...prev, source: nextSource }));
                          }}
                          onClear={() => {
                            setPickupPin(null);
                            setGpsContext(null);
                            setGpsError('');
                            setReqForm((prev) => ({ ...prev, source: '' }));
                          }}
                          onSelectPlace={handleSelectPickupSuggestion}
                          trailingAction={
                            <IconButton
                              label="Use current GPS"
                              variant="ghost"
                              onClick={handleUseCurrentGps}
                              disabled={gpsLoading}
                            >
                              {gpsLoading ? (
                                <Loader2 className="h-4 w-4 animate-spin text-accent" strokeWidth={1.75} />
                              ) : (
                                <Crosshair className="h-4 w-4 text-accent" strokeWidth={1.75} />
                              )}
                            </IconButton>
                          }
                        />
                      </div>

                      <div className="pt-1">
                        <PlaceAutocompleteInput
                          ariaLabel="Drop destination"
                          placeholder="Drop destination (BITM Campus)"
                          required
                          value={reqForm.destination}
                          onFocus={() => setPickTarget('destination')}
                          onChange={(nextDest) =>
                            setReqForm((prev) => ({ ...prev, destination: nextDest }))
                          }
                          onClear={() => {
                            setDropPin(null);
                            setReqForm((prev) => ({ ...prev, destination: '' }));
                          }}
                          onSelectPlace={handleSelectDestinationSuggestion}
                          trailingAction={
                            <IconButton
                              label="Swap pickup and destination"
                              variant="ghost"
                              onClick={handleSwapEndpoints}
                            >
                              <ArrowUpDown className="h-4 w-4 text-ink-secondary" strokeWidth={1.75} />
                            </IconButton>
                          }
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {gpsLoading && (
                  <div className="flex items-center gap-2 px-1">
                    <span className="text-[12px] text-ink-secondary">Locating...</span>
                    <Skeleton className="h-3 w-36" />
                  </div>
                )}

                {!gpsLoading && gpsContext && (
                  <p className="line-clamp-2 px-1 text-[12px] leading-4 text-ink-tertiary">
                    {gpsContext.localityLabel} · Near {gpsContext.nearestPlace?.shortName || 'BITM'}{' '}
                    <span className="select-text font-mono tabular-nums">
                      ({gpsContext.lat.toFixed(5)}, {gpsContext.lng.toFixed(5)})
                    </span>
                  </p>
                )}

                {!gpsLoading && gpsError && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-subtle bg-status-danger-tint px-3 py-2 text-[12px] text-status-danger-fg">
                    <span className="min-w-0 truncate">{gpsError}</span>
                    <button
                      type="button"
                      onClick={handleUseCurrentGps}
                      className="shrink-0 font-medium underline"
                    >
                      Retry
                    </button>
                  </div>
                )}

                <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto snap-x lg:flex-wrap lg:overflow-visible">
                  {['Sanganakal', 'Allipura', 'Infantry Road', 'Patel Nagar', 'Central Bus Stand', 'Ballari Junction'].map(
                    (hubName) => {
                      const place = BALLARI_PLACES.find((p) => p.shortName === hubName);
                      if (!place) return null;
                      return (
                        <Chip
                          key={place.shortName}
                          selected={reqForm.source === place.name}
                          onClick={() => handleQuickPickupSelect(place)}
                          className="px-2.5"
                        >
                          {place.shortName}
                        </Chip>
                      );
                    }
                  )}
                </div>

                <div className="min-w-0">
                  <label className="mb-1 block text-[12px] font-medium text-ink-secondary">
                    Vehicle preference
                  </label>
                  <SegmentedControl
                    ariaLabel="Vehicle preference"
                    fullWidth
                    value={reqForm.vehiclePreference}
                    onChange={(val) => setReqForm((prev) => ({ ...prev, vehiclePreference: val }))}
                    options={[
                      { value: 'any', label: 'Any' },
                      { value: 'bike', label: 'Bike', icon: Bike },
                      { value: 'car', label: 'Car', icon: Car },
                    ]}
                  />
                </div>

                <div className="min-w-0">
                  <label className="mb-1 block text-[12px] font-medium text-ink-secondary">
                    Note for rider (optional)
                  </label>
                  <input
                    type="text"
                    value={reqForm.note}
                    onChange={(e) => setReqForm((prev) => ({ ...prev, note: e.target.value }))}
                    placeholder="e.g. Near main gate corner"
                    className="min-h-[44px] lg:min-h-[40px] w-full rounded-lg border border-subtle bg-canvas px-3 text-[16px] lg:text-[13px] text-ink-primary placeholder:text-ink-tertiary outline-none"
                  />
                </div>

                <div className="space-y-2 border-t border-divider pt-2.5 text-[13px]">
                  <label className="flex cursor-pointer items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-ink-secondary">
                      <Clock className="h-4 w-4 text-ink-tertiary" strokeWidth={1.75} />
                      Schedule for later
                    </span>
                    <input
                      type="checkbox"
                      checked={scheduleEnabled}
                      onChange={(e) => setScheduleEnabled(e.target.checked)}
                      className="h-4 w-4 accent-[var(--accent)]"
                    />
                  </label>
                  {scheduleEnabled && (
                    <input
                      type="datetime-local"
                      value={scheduledAt}
                      onChange={(e) => setScheduledAt(e.target.value)}
                      className="min-h-[44px] w-full rounded-lg border border-subtle bg-canvas px-3 font-mono text-[13px] text-ink-primary outline-none"
                    />
                  )}
                  <label className="flex cursor-pointer items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-ink-secondary">
                      <Mail className="h-4 w-4 text-ink-tertiary" strokeWidth={1.75} />
                      Notify guardian by email
                    </span>
                    <input
                      type="checkbox"
                      checked={notifyGuardianDefault}
                      onChange={(e) => setNotifyGuardianDefault(e.target.checked)}
                      className="h-4 w-4 accent-[var(--accent)]"
                    />
                  </label>
                </div>
              </form>
            )}

            {/* ==============================================================
                TAB 2: RIDER CONSOLE (6a, 6b, 6f)
               ============================================================== */}
            {tab === 'drive' && (
              <div className="space-y-4">
                {/* 6a. Online / Offline Toggle */}
                <div className="flex items-center justify-between gap-3 rounded-control bg-raised p-3.5">
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold text-ink-primary">
                      {isOnlineRider ? 'Online for campus requests' : 'Offline'}
                    </p>
                    <p className="mt-0.5 text-[12px] text-ink-secondary">
                      {hasVehicle
                        ? `${currentUser.vehicleType} · ${currentUser.vehicleModel || 'Verified vehicle'}`
                        : 'Register a Bike or Car in Profile to drive'}
                    </p>
                  </div>
                  <Button
                    variant={isOnlineRider ? 'danger' : 'primary'}
                    size="sm"
                    disabled={!hasVehicle}
                    onClick={() => toggleOnlineRider(!isOnlineRider)}
                  >
                    {isOnlineRider ? 'Go Offline' : 'Go Online'}
                  </Button>
                </div>

                {/* 6b. Incoming Offer Cards (25s countdown, NO passenger phone) */}
                {incomingOffers.length === 0 ? (
                  <div className="py-5 text-center">
                    <p className="text-[13px] text-ink-secondary">
                      {isOnlineRider
                        ? 'Listening for nearest same-gender ride offers...'
                        : 'Go online to receive directed 25s pickup offers.'}
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-divider">
                    {incomingOffers.map((offer) => {
                      const ride = offer.rides;
                      if (!ride) return null;
                      const secsLeft = Math.max(
                        0,
                        Math.ceil(new Date(offer.expires_at).getTime() / 1000) - nowSec
                      );
                      const routeKm = ((Number(ride.distance_m || 0) || 0) / 1000).toFixed(1);
                      const pickupKm = (Number(offer.distance_to_pickup_m || 0) / 1000).toFixed(1);

                      return (
                        <div key={offer.id} className="space-y-3 py-3.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="text-[14px] font-semibold text-ink-primary">
                                {ride.passenger_first_name}
                              </span>
                              <span className="inline-flex items-center gap-1 font-mono text-[12px] text-ink-secondary tabular-nums">
                                <Star
                                  className="h-3.5 w-3.5 fill-status-warning text-status-warning"
                                  strokeWidth={1.75}
                                />
                                {Number(ride.passenger_rating || 5.0).toFixed(1)}
                              </span>
                            </div>
                            <StatusBadge label={`${secsLeft}s`} mono tone="warning" dot={false} />
                          </div>

                          <p className="text-[13px] font-medium text-ink-primary">
                            {ride.pickup_text} → {ride.drop_text}
                          </p>

                          <div className="flex flex-wrap gap-3 font-mono text-[12px] text-ink-secondary tabular-nums">
                            <span>{pickupKm} km to pickup</span>
                            <span>{routeKm} km trip</span>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <Button
                              variant="secondary"
                              disabled={actionLoading}
                              onClick={() => respondToOffer(ride.id, 'decline')}
                            >
                              Decline
                            </Button>
                            <Button
                              variant="primary"
                              disabled={actionLoading}
                              onClick={() => respondToOffer(ride.id, 'accept')}
                            >
                              Accept
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* 6f. Rider Stats */}
                <div className="grid grid-cols-3 gap-2 border-t border-divider pt-3 text-center">
                  <div className="rounded-control bg-canvas p-2.5">
                    <p className="font-mono text-[16px] font-semibold text-ink-primary tabular-nums">
                      {riderStats.ridesGiven}
                    </p>
                    <p className="text-[11px] text-ink-secondary">Rides given</p>
                  </div>
                  <div className="rounded-control bg-canvas p-2.5">
                    <p className="font-mono text-[16px] font-semibold text-ink-primary tabular-nums">
                      {riderStats.ratingAvg.toFixed(1)}
                    </p>
                    <p className="text-[11px] text-ink-secondary">Rating</p>
                  </div>
                  <div className="rounded-control bg-canvas p-2.5">
                    <p className="font-mono text-[16px] font-semibold text-ink-primary tabular-nums">
                      {riderStats.cancellationRate}%
                    </p>
                    <p className="text-[11px] text-ink-secondary">Cancel rate</p>
                  </div>
                </div>
              </div>
            )}

            {/* ==============================================================
                TAB 3: ACTIVITY / HISTORY (5g)
               ============================================================== */}
            {tab === 'activity' && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[13px] font-semibold text-ink-primary">Past rides</h3>
                  <button
                    type="button"
                    onClick={refreshPoolState}
                    className="inline-flex items-center gap-1 text-[12px] text-ink-secondary hover-text"
                  >
                    <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Refresh
                  </button>
                </div>

                {history.length === 0 ? (
                  <p className="py-6 text-center text-[13px] text-ink-secondary">
                    No past campus pool rides yet.
                  </p>
                ) : (
                  <div className="divide-y divide-divider">
                    {history.map((r) => {
                      const existingRating = myRatingsMap.get(r.id);
                      const canRate = r.status === 'completed' && r.rider_id && !existingRating;
                      const distKm = ((Number(r.distance_m || 0) || 0) / 1000).toFixed(1);
                      return (
                        <div key={r.id} className="space-y-1.5 py-3">
                          <div className="flex items-center justify-between gap-2">
                            <StatusBadge
                              label={String(r.status || '').toUpperCase()}
                              tone={STATUS_TONES[r.status] || 'neutral'}
                            />
                            <span className="font-mono text-[11px] text-ink-tertiary tabular-nums">
                              {formatDateShort(r.requested_at)} · {formatTime(r.requested_at)}
                            </span>
                          </div>
                          <p className="truncate text-[13px] font-medium text-ink-primary">
                            {r.pickup_text} → {r.drop_text}
                          </p>
                          <div className="flex items-center justify-between gap-2 text-[12px] text-ink-secondary">
                            <span className="font-mono tabular-nums">
                              {distKm} km · {r.rider_plate || r.vehicle_pref}
                            </span>
                            {existingRating ? (
                              <span className="inline-flex items-center gap-1 font-mono text-ink-primary tabular-nums">
                                <Star
                                  className="h-3.5 w-3.5 fill-status-warning text-status-warning"
                                  strokeWidth={1.75}
                                />
                                {existingRating.stars}
                              </span>
                            ) : canRate ? (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => setCompletedSummaryRide(r)}
                              >
                                Rate ride
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </ResponsiveSheet>

      {/* Modals */}
      <InRideChatModal
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        messages={messages}
        currentUserId={currentUser.id}
        onSendMessage={(txt) => sendChatMessage(activeRide?.id, txt)}
      />

      <CompletedRatingModal
        open={Boolean(completedSummaryRide)}
        ride={completedSummaryRide}
        onClose={() => setCompletedSummaryRide(null)}
        onSubmitRating={submitRating}
        onSubmitReport={submitReport}
        submitting={actionLoading}
      />

      <Modal
        open={cancelModalOpen}
        onClose={() => setCancelModalOpen(false)}
        title="Cancel ride"
        subtitle="Select a reason. Repeated cancellations may pause access."
      >
        <form onSubmit={handleConfirmCancel} className="space-y-4">
          <div className="space-y-1.5">
            {CANCEL_REASONS.map((reason) => (
              <label
                key={reason}
                className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-control border border-subtle bg-canvas px-3 text-[13px]"
              >
                <input
                  type="radio"
                  name="cancel-reason"
                  checked={cancelReason === reason}
                  onChange={() => setCancelReason(reason)}
                  className="accent-[var(--accent)]"
                />
                <span className="text-ink-primary">{reason}</span>
              </label>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCancelModalOpen(false)}>
              Keep ride
            </Button>
            <Button type="submit" variant="danger" disabled={actionLoading}>
              Confirm cancel
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={overrideDropOpen}
        onClose={() => setOverrideDropOpen(false)}
        title="End ride away from drop?"
        subtitle="You are outside the 300m drop zone. Add a brief reason."
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!overrideReason.trim() || !activeRide) return;
            const res = await runRideTransition(activeRide.id, 'completed', {
              overrideReason: overrideReason.trim(),
            });
            if (res?.ok) {
              setOverrideDropOpen(false);
              setOverrideReason('');
            }
          }}
          className="space-y-3"
        >
          <div className="flex items-start gap-2 rounded-control bg-status-warning-tint p-3 text-[12px] text-status-warning-fg">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span>Override events are logged for campus safety review.</span>
          </div>
          <input
            type="text"
            required
            value={overrideReason}
            onChange={(e) => setOverrideReason(e.target.value)}
            placeholder="e.g. Passenger asked to drop at front gate"
            className="min-h-[44px] w-full rounded-control border border-subtle bg-canvas px-3 text-[16px] lg:text-[14px] text-ink-primary outline-none"
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOverrideDropOpen(false)}>
              Back
            </Button>
            <Button type="submit" variant="primary" disabled={actionLoading || !overrideReason.trim()}>
              End ride
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
