import React, { useCallback, useEffect, useState } from 'react';
import { ShieldAlert, Flag, Ban, CheckCircle2, RefreshCw, MapPin, Car } from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import { formatDateShort, formatTime } from '../utils/formatters';
import { Card, StatusBadge, Button } from './ui';

export default function AdminRideSafetyPanel({ addToast }) {
  const [snapshot, setSnapshot] = useState({
    rides: [],
    sosAlerts: [],
    reports: [],
    flaggedUsers: [],
    sosLocations: [],
  });
  const [loading, setLoading] = useState(true);

  const loadSnapshot = useCallback(async () => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const { data, error } = await supabase.functions.invoke('ride-safety', {
      body: { action: 'admin_snapshot' },
    });
    if (!error && data?.ok) {
      setSnapshot({
        rides: data.rides || [],
        sosAlerts: data.sosAlerts || [],
        reports: data.reports || [],
        flaggedUsers: data.flaggedUsers || [],
        sosLocations: data.sosLocations || [],
      });
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadSnapshot();
    if (!supabase) return undefined;
    const channel = supabase
      .channel('ridex-admin-sos-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sos_alerts' }, () => {
        loadSnapshot();
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadSnapshot]);

  const runAction = async (payload, toastMsg) => {
    const { data, error } = await supabase.functions.invoke('ride-safety', {
      body: { action: 'admin_action', ...payload },
    });
    if (error || !data?.ok) {
      addToast?.('Action Failed', data?.error || error?.message || 'Error', 'error');
      return;
    }
    addToast?.('Updated', toastMsg, 'success');
    loadSnapshot();
  };

  const locByRideId = new Map((snapshot.sosLocations || []).map((l) => [l.ride_id, l]));
  const activeSos = snapshot.sosAlerts.filter((a) => a.status === 'active');

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-[17px] font-semibold text-ink-primary">Ride Pool Safety &amp; SOS</h3>
          <p className="text-[13px] text-ink-secondary">
            Live rider coordinates are visible to Admins strictly for active SOS alerts.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={loadSnapshot} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.75} />
          Refresh
        </Button>
      </div>

      {/* SOS Alerts */}
      <Card padding="md" className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-status-danger-fg" strokeWidth={1.75} />
            <h4 className="text-[14px] font-semibold text-ink-primary">SOS Alerts</h4>
          </div>
          <StatusBadge label={`${activeSos.length} active`} mono tone={activeSos.length > 0 ? 'danger' : 'neutral'} />
        </div>

        {snapshot.sosAlerts.length === 0 ? (
          <p className="text-[13px] text-ink-secondary">No SOS alerts triggered.</p>
        ) : (
          <div className="divide-y divide-divider">
            {snapshot.sosAlerts.map((alert) => {
              const sosLoc = locByRideId.get(alert.ride_id);
              const lat = sosLoc?.rider_lat ?? alert.lat;
              const lng = sosLoc?.rider_lng ?? alert.lng;
              return (
                <div key={alert.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <StatusBadge
                        label={alert.status.toUpperCase()}
                        tone={alert.status === 'active' ? 'danger' : 'success'}
                      />
                      <span className="font-mono text-[12px] text-ink-tertiary tabular-nums">
                        {formatDateShort(alert.created_at)} · {formatTime(alert.created_at)}
                      </span>
                    </div>
                    <p className="font-mono text-[12px] text-ink-secondary tabular-nums">
                      Ride: {alert.ride_id.slice(0, 8)} · By: {alert.triggered_by}
                    </p>
                    {Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) && (
                      <a
                        href={`https://maps.google.com/?q=${lat},${lng}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-[12px] text-accent hover:underline"
                      >
                        <MapPin className="h-3.5 w-3.5" strokeWidth={1.75} />
                        {Number(lat).toFixed(5)}, {Number(lng).toFixed(5)}
                      </a>
                    )}
                  </div>
                  {alert.status === 'active' && (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => runAction({ targetAction: 'resolve_sos', alertId: alert.id }, 'SOS marked resolved')}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Resolve SOS
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Flagged & Suspended Users */}
      <Card padding="md" className="space-y-3">
        <div className="flex items-center gap-2">
          <Ban className="h-4 w-4 text-status-warning-fg" strokeWidth={1.75} />
          <h4 className="text-[14px] font-semibold text-ink-primary">Flagged &amp; Abuse Review</h4>
        </div>

        {snapshot.flaggedUsers.length === 0 ? (
          <p className="text-[13px] text-ink-secondary">No users flagged for low ratings or excessive cancellations.</p>
        ) : (
          <div className="divide-y divide-divider">
            {snapshot.flaggedUsers.map((u) => {
              const isSuspended = u.suspended_until && new Date(u.suspended_until).getTime() > Date.now();
              return (
                <div key={u.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="text-[14px] font-medium text-ink-primary">
                      {u.name} <span className="font-mono text-[12px] text-ink-secondary">({u.usn})</span>
                    </p>
                    <p className="font-mono text-[12px] text-ink-secondary tabular-nums">
                      Rating: {Number(u.rating_avg || 5).toFixed(2)} ({u.rating_count}) · 24h cancels: {u.cancel_count_24h || 0}
                    </p>
                  </div>
                  <Button
                    variant={isSuspended ? 'secondary' : 'danger'}
                    size="sm"
                    onClick={() =>
                      runAction(
                        { targetAction: 'suspend_user', studentId: u.id, hours: isSuspended ? 0 : 24 },
                        isSuspended ? 'User unsuspended' : 'User suspended for 24h'
                      )
                    }
                  >
                    {isSuspended ? 'Unsuspend' : 'Suspend 24h'}
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Reports */}
      <Card padding="md" className="space-y-3">
        <div className="flex items-center gap-2">
          <Flag className="h-4 w-4 text-accent" strokeWidth={1.75} />
          <h4 className="text-[14px] font-semibold text-ink-primary">Trip Incident Reports</h4>
        </div>
        {snapshot.reports.length === 0 ? (
          <p className="text-[13px] text-ink-secondary">No ride incident reports.</p>
        ) : (
          <div className="divide-y divide-divider">
            {snapshot.reports.map((rep) => (
              <div key={rep.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-ink-primary">{rep.reason}</p>
                  <p className="text-[12px] text-ink-secondary">{rep.details || 'No extra details'}</p>
                  <p className="font-mono text-[11px] text-ink-tertiary">
                    Reported: {rep.reported_user_id} · By: {rep.reporter_id}
                  </p>
                </div>
                <StatusBadge label={rep.status.toUpperCase()} tone={rep.status === 'open' ? 'warning' : 'success'} />
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Active & Recent Rides (no non-SOS live GPS exposed) */}
      <Card padding="md" className="space-y-3">
        <div className="flex items-center gap-2">
          <Car className="h-4 w-4 text-accent" strokeWidth={1.75} />
          <h4 className="text-[14px] font-semibold text-ink-primary">Ride Pool Records</h4>
        </div>
        {snapshot.rides.length === 0 ? (
          <p className="text-[13px] text-ink-secondary">No pool rides recorded yet.</p>
        ) : (
          <div className="divide-y divide-divider">
            {snapshot.rides.slice(0, 20).map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[13px]">
                <div className="min-w-0">
                  <p className="truncate font-medium text-ink-primary">
                    {r.pickup_text} → {r.drop_text}
                  </p>
                  <p className="font-mono text-[12px] text-ink-secondary tabular-nums">
                    {r.passenger_first_name} → {r.rider_name || 'Unassigned'} {r.rider_plate ? `(${r.rider_plate})` : ''}
                  </p>
                </div>
                <StatusBadge label={r.status.toUpperCase()} tone={r.has_sos ? 'danger' : 'neutral'} />
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
