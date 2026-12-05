// src/components/domain/AdminSosBanner.jsx
import React, { useState, useEffect, useRef, useMemo, lazy, Suspense } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ShieldAlert,
  MapPin,
  CheckCircle2,
  Check,
  Volume2,
  VolumeX,
  Phone,
  Bus,
  Clock,
  ExternalLink
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import {
  resolveAdminSosTenantId,
  subscribeToActiveSosRTDB,
  acknowledgeSosAlert,
  resolveSosAlert
} from '../../services/sos';
import { subscribeToBus, subscribeToLiveBusRTDB, mergeBusWithTelemetry } from '../../services/transit';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';

const LazyTransitMap = lazy(() => import('../TransitMap'));

function playEmergencyChime() {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const tones = [
      { freq: 880, start: 0, dur: 0.16 },
      { freq: 660, start: 0.19, dur: 0.16 },
      { freq: 880, start: 0.38, dur: 0.22 }
    ];

    tones.forEach(({ freq, start, dur }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + start);
      gain.gain.setValueAtTime(0.001, now + start);
      gain.gain.exponentialRampToValueAtTime(0.18, now + start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + dur + 0.02);
    });

    setTimeout(() => {
      try { ctx.close(); } catch { /* ignore */ }
    }, 900);
  } catch {
    // Graceful no-op when browser blocks audio before gesture
  }
}

export function AdminSosBanner() {
  const navigate = useNavigate();
  const { profile, currentUser } = useAuth();
  const { showSuccess, showError } = useToast();

  const [alerts, setAlerts] = useState([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [muted, setMuted] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [mapAlert, setMapAlert] = useState(null);
  const [linkedBusDoc, setLinkedBusDoc] = useState(null);
  const [linkedBusRtdb, setLinkedBusRtdb] = useState(null);

  const chimedIdsRef = useRef(new Set());
  const mutedRef = useRef(muted);
  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  // Persistent Admin RTDB subscription (intentionally NOT detached on hidden tab so background chimes still play)
  useEffect(() => {
    let active = true;
    let unsub = null;

    resolveAdminSosTenantId().then((rtdbTenantId) => {
      if (!active) return;
      unsub = subscribeToActiveSosRTDB(
        rtdbTenantId,
        (nextAlerts) => {
          setAlerts(nextAlerts);
          const unseenUrgent = nextAlerts.filter(
            (a) => a.status === 'active' && !chimedIdsRef.current.has(a.id)
          );
          if (unseenUrgent.length > 0) {
            unseenUrgent.forEach((a) => chimedIdsRef.current.add(a.id));
            if (!mutedRef.current) {
              playEmergencyChime();
            }
          }
        },
        () => {}
      );
    });

    return () => {
      active = false;
      if (unsub) unsub();
    };
  }, [currentUser?.uid, profile?.tenantId]);

  // Fetch linked bus & RTDB live location only while View on Map modal is open
  useEffect(() => {
    if (!mapAlert?.busId) {
      setLinkedBusDoc(null);
      setLinkedBusRtdb(null);
      return () => {};
    }
    const unsubDoc = subscribeToBus(mapAlert.busId, setLinkedBusDoc, () => {});
    const unsubRtdb = subscribeToLiveBusRTDB(mapAlert.busId, setLinkedBusRtdb, () => {});
    return () => {
      unsubDoc();
      unsubRtdb();
    };
  }, [mapAlert?.busId]);

  const linkedBus = useMemo(() => {
    if (!linkedBusDoc) return null;
    const overlay = linkedBusRtdb ? { [linkedBusDoc.id]: linkedBusRtdb, [linkedBusDoc.number]: linkedBusRtdb } : {};
    return mergeBusWithTelemetry(linkedBusDoc, overlay);
  }, [linkedBusDoc, linkedBusRtdb]);

  const currentAlert = useMemo(() => {
    if (alerts.length === 0) return null;
    const safeIdx = Math.min(selectedIndex, alerts.length - 1);
    return alerts[safeIdx] || alerts[0];
  }, [alerts, selectedIndex]);

  if (!currentAlert && !mapAlert) return null;

  const isUrgent = currentAlert?.status === 'active';

  const handleAcknowledge = async (alert) => {
    if (!alert) return;
    setBusyId(alert.id);
    try {
      await acknowledgeSosAlert(alert, profile);
      showSuccess(`Acknowledged SOS from ${alert.userName}`);
    } catch (err) {
      showError(err?.message || 'Failed to acknowledge SOS');
    } finally {
      setBusyId(null);
    }
  };

  const handleResolve = async (alert) => {
    if (!alert) return;
    setBusyId(alert.id);
    try {
      await resolveSosAlert(alert, profile);
      if (mapAlert?.id === alert.id) setMapAlert(null);
      showSuccess(`Resolved SOS from ${alert.userName}`);
    } catch (err) {
      showError(err?.message || 'Failed to resolve SOS');
    } finally {
      setBusyId(null);
    }
  };

  const formatTime = (ts) => {
    if (!ts) return 'Just now';
    const d = new Date(Number(ts));
    if (isNaN(d.getTime())) return 'Just now';
    return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
  };

  return (
    <>
      {currentAlert && (
        <div
          role="alert"
          aria-live="assertive"
          className={`shrink-0 px-3 sm:px-6 py-2.5 border-b shadow-sm transition-colors ${
            isUrgent
              ? 'bg-rose-600 border-rose-700 text-white'
              : 'bg-amber-600 border-amber-700 text-white'
          }`}
        >
          <div className="max-w-7xl mx-auto flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            {/* Alert Summary */}
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              <div className="p-1.5 rounded-lg bg-white/15 shrink-0">
                <ShieldAlert className={`w-4 h-4 ${isUrgent ? 'animate-pulse' : ''}`} />
              </div>

              <div className="min-w-0 flex-1 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-extrabold uppercase tracking-wider text-[11px]">
                    {isUrgent ? 'Emergency SOS' : 'SOS Acknowledged'}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-black/20 font-mono text-[10px] uppercase font-bold">
                    {currentAlert.role || 'user'}
                  </span>
                  <span className="font-bold truncate">{currentAlert.userName}</span>
                  <span className="opacity-85 flex items-center gap-1 font-mono text-[11px]">
                    <Bus className="w-3 h-3" /> Bus #{currentAlert.busNumber || 'Unassigned'}
                  </span>
                  {currentAlert.phone && (
                    <a
                      href={`tel:${currentAlert.phone}`}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/15 hover:bg-white/25 font-mono text-[11px] text-white no-underline"
                    >
                      <Phone className="w-3 h-3" /> {currentAlert.phone}
                    </a>
                  )}
                  <span className="inline-flex items-center gap-1 opacity-90 font-mono text-[10px]">
                    <Clock className="w-3 h-3" /> {formatTime(currentAlert.timestamp)}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-white/15 text-[10px] font-semibold">
                    {currentAlert.locationSource === 'device_gps'
                      ? 'Phone GPS'
                      : currentAlert.locationSource === 'bus_rtdb_fallback'
                      ? 'Bus GPS Fallback'
                      : 'No GPS Fix'}
                  </span>
                </div>

                {alerts.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    <span className="text-[10px] font-semibold opacity-90">
                      {alerts.length} active alerts:
                    </span>
                    {alerts.map((item, idx) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelectedIndex(idx)}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer transition-colors ${
                          item.id === currentAlert.id
                            ? 'bg-white text-rose-700'
                            : 'bg-black/20 hover:bg-black/30 text-white'
                        }`}
                      >
                        {item.userName} (#{item.busNumber || '—'})
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Banner Action Controls */}
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer"
                title={muted ? 'Unmute SOS chime' : 'Mute SOS chime'}
                aria-label={muted ? 'Unmute SOS chime' : 'Mute SOS chime'}
              >
                {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              </button>

              <button
                type="button"
                onClick={() => setMapAlert(currentAlert)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white text-rose-700 hover:bg-rose-50 font-bold text-xs shadow-xs cursor-pointer transition-colors"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>View on Map</span>
              </button>

              {isUrgent && (
                <button
                  type="button"
                  disabled={busyId === currentAlert.id}
                  onClick={() => handleAcknowledge(currentAlert)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-black/25 hover:bg-black/35 text-white font-bold text-xs cursor-pointer disabled:opacity-50 transition-colors"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Acknowledge</span>
                </button>
              )}

              <button
                type="button"
                disabled={busyId === currentAlert.id}
                onClick={() => handleResolve(currentAlert)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs shadow-xs cursor-pointer disabled:opacity-50 transition-colors"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Resolve</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* On-Demand SOS Location Map Modal */}
      <Modal
        isOpen={Boolean(mapAlert)}
        onClose={() => setMapAlert(null)}
        size="xl"
        title={mapAlert ? `SOS Location — ${mapAlert.userName}` : 'SOS Location'}
        subtitle={
          mapAlert
            ? `${String(mapAlert.role || '').toUpperCase()} · Bus #${mapAlert.busNumber || 'Unassigned'}${mapAlert.phone ? ` · ${mapAlert.phone}` : ''}`
            : ''
        }
      >
        {mapAlert && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`px-2 py-0.5 rounded font-bold text-[11px] uppercase ${
                  mapAlert.status === 'active' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'
                }`}>
                  {mapAlert.status}
                </span>
                <span className="font-mono text-slate-700">
                  {mapAlert.lat != null && mapAlert.lng != null
                    ? `${Number(mapAlert.lat).toFixed(5)}, ${Number(mapAlert.lng).toFixed(5)}`
                    : 'No GPS coordinates captured'}
                </span>
                <span className="text-slate-500">
                  ({mapAlert.locationSource === 'device_gps'
                    ? 'Sender Phone GPS'
                    : mapAlert.locationSource === 'bus_rtdb_fallback'
                    ? 'Bus Last RTDB GPS'
                    : 'GPS Unavailable'})
                </span>
              </div>

              <div className="flex items-center gap-2">
                {mapAlert.busId && (
                  <Button
                    variant="outline"
                    size="xs"
                    icon={ExternalLink}
                    onClick={() => {
                      const bId = mapAlert.busId;
                      setMapAlert(null);
                      navigate(`/admin/track?busId=${encodeURIComponent(bId)}`);
                    }}
                  >
                    Open Fleet Console
                  </Button>
                )}
                {mapAlert.status === 'active' && (
                  <Button
                    variant="secondary"
                    size="xs"
                    icon={Check}
                    loading={busyId === mapAlert.id}
                    onClick={() => handleAcknowledge(mapAlert)}
                  >
                    Acknowledge
                  </Button>
                )}
                <Button
                  variant="success"
                  size="xs"
                  icon={CheckCircle2}
                  loading={busyId === mapAlert.id}
                  onClick={() => handleResolve(mapAlert)}
                >
                  Resolve
                </Button>
              </div>
            </div>

            <div className="h-[360px] sm:h-[440px] w-full">
              <Suspense
                fallback={
                  <div className="h-full w-full flex items-center justify-center bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-500">
                    Loading map...
                  </div>
                }
              >
                <LazyTransitMap
                  buses={linkedBus ? [linkedBus] : []}
                  selectedBusId={linkedBus?.id || null}
                  sosMarker={mapAlert}
                  singleBusMode={Boolean(linkedBus)}
                />
              </Suspense>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

export default AdminSosBanner;
