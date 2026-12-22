import React, { useEffect, useState, Suspense, lazy } from 'react';
import { ShieldCheck, ArrowLeft } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { Card, StatusBadge, Button, Skeleton } from '../ui';

const MapView = lazy(() => import('../MapView'));

export default function SharedTripView({ token }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const load = async () => {
      if (!supabase) {
        if (active) {
          setError('Cloud configuration unavailable.');
          setLoading(false);
        }
        return;
      }
      const { data: res, error: invokeErr } = await supabase.functions.invoke('get-shared-trip', {
        body: { token },
      });
      if (!active) return;
      if (invokeErr || !res?.ok) {
        setError(res?.error || invokeErr?.message || 'Shared trip link not found.');
      } else {
        setData(res);
        setError('');
      }
      setLoading(false);
    };

    load();
    const timer = setInterval(load, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [token]);

  const ride = data?.ride || null;
  const loc = data?.location || null;

  const mapPreview = ride
    ? {
        id: ride.id,
        status: ride.status,
        pickupLat: ride.pickup_lat,
        pickupLng: ride.pickup_lng,
        pickupLabel: ride.pickup_text,
        destLat: ride.drop_lat,
        destLng: ride.drop_lng,
        destLabel: ride.drop_text,
        riderLat: data?.isActive && loc ? loc.rider_lat : null,
        riderLng: data?.isActive && loc ? loc.rider_lng : null,
        riderHeading: data?.isActive && loc ? loc.heading : null,
        acceptedBy: {
          riderName: ride.rider_name,
          vehicleType: ride.rider_vehicle_type,
        },
      }
    : null;

  return (
    <div className="min-h-screen bg-canvas px-4 py-6 text-ink-primary pt-safe pb-safe">
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-accent" strokeWidth={1.75} />
            <h1 className="text-[18px] font-semibold">RIDEX Live Trip Share</h1>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              window.location.href = window.location.pathname;
            }}
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
            Open RIDEX
          </Button>
        </div>

        {loading ? (
          <Skeleton className="h-64 w-full" />
        ) : error ? (
          <Card padding="lg">
            <p className="text-[14px] text-status-danger-fg">{error}</p>
          </Card>
        ) : (
          <>
            <Card className="overflow-hidden">
              <div className="h-[340px] w-full">
                <Suspense fallback={<Skeleton className="h-full w-full rounded-none" />}>
                  <MapView previewRequest={mapPreview} canDropPin={false} className="h-full" />
                </Suspense>
              </div>
            </Card>

            <Card padding="md" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[14px] font-semibold">
                  {ride.passenger_first_name} · Free campus pool
                </p>
                <StatusBadge
                  label={String(ride.status || '').toUpperCase()}
                  tone={data.isActive ? 'accent' : ride.status === 'completed' ? 'success' : 'neutral'}
                />
              </div>

              <p className="text-[13px] text-ink-secondary">
                {ride.pickup_text} → {ride.drop_text}
              </p>

              {ride.rider_name && (
                <div className="rounded-control bg-raised px-3 py-2.5 text-[13px]">
                  <p className="font-medium text-ink-primary">{ride.rider_name}</p>
                  <p className="font-mono text-[12px] text-ink-secondary tabular-nums">
                    {ride.rider_vehicle_type} · {ride.rider_plate}
                  </p>
                </div>
              )}

              {!data.isActive && (
                <p className="text-[12px] text-ink-tertiary">
                  Trip has ended. Live location sharing stopped automatically.
                </p>
              )}
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
