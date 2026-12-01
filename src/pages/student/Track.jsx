// src/pages/student/Track.jsx
import React, { useState, useEffect, useMemo } from 'react';
import { AlertCircle } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  subscribeToBuses,
  getBusTrackingHealth,
  pollCachedBusLocation
} from '../../services/transit';
import FleetMap from '../../components/domain/FleetMap';
import { PageHeader } from '../../components/layout/PageHeader';
import { Card, CardHeader, CardTitle } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';

export function StudentTrack() {
  const { user } = useAuth();
  const [buses, setBuses] = useState([]);
  const [selectedBusId, setSelectedBusId] = useState('');
  const [cachedTelemetry, setCachedTelemetry] = useState(null);
  const [nowTick, setNowTick] = useState(Date.now());

  useEffect(() => {
    const unsub = subscribeToBuses((list) => {
      setBuses(list);
      if (!selectedBusId && list.length > 0) {
        const targetNum = String(user?.assignedBusNumber || user?.busNumber || user?.assignedBus || '').trim().toLowerCase();
        const targetId = user?.assignedBusId || user?.busId || '';
        const studentBus = list.find(
          (b) =>
            (targetId && b.id === targetId) ||
            (targetNum && String(b.number || '').trim().toLowerCase() === targetNum)
        );
        setSelectedBusId(studentBus ? studentBus.id : list[0].id);
      }
    });
    return () => unsub();
  }, [user, selectedBusId]);

  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 10000);
    return () => clearInterval(timer);
  }, []);

  // Register Student as Active Watcher in Backend Cache & Pull Fresh Coordinates
  useEffect(() => {
    if (!selectedBusId) return;
    let active = true;

    const pollCache = async () => {
      const cached = await pollCachedBusLocation(selectedBusId, true);
      if (active && cached && cached.lat != null && cached.lng != null) {
        setCachedTelemetry(cached);
      }
    };

    pollCache();
    const interval = setInterval(pollCache, 15000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [selectedBusId]);

  const currentBus = useMemo(() => {
    const base = buses.find((b) => b.id === selectedBusId) || null;
    if (!base) return null;
    const baseMs = typeof base.lastUpdated === 'number'
      ? base.lastUpdated
      : (base.updatedAt?.toMillis ? base.updatedAt.toMillis() : 0);
    if (
      cachedTelemetry &&
      (cachedTelemetry.busId === base.id || cachedTelemetry.busId === base.number) &&
      cachedTelemetry.timestamp > baseMs
    ) {
      return {
        ...base,
        location: { lat: cachedTelemetry.lat, lng: cachedTelemetry.lng },
        speed: cachedTelemetry.speed ?? base.speed,
        isTracking: cachedTelemetry.isTracking ?? base.isTracking,
        lastUpdated: cachedTelemetry.timestamp,
        locationSource: cachedTelemetry.source || base.locationSource,
        activeWatchers: cachedTelemetry.activeWatchers ?? base.activeWatchers,
        activeBroadcaster: cachedTelemetry.activeBroadcaster || base.activeBroadcaster
      };
    }
    return base;
  }, [buses, selectedBusId, cachedTelemetry]);

  const health = useMemo(() => getBusTrackingHealth(currentBus, 110), [currentBus, nowTick]);

  return (
    <div className="max-w-4xl mx-auto space-y-4 font-sans text-slate-900">
      <PageHeader
        title="Track Your Campus Bus"
        subtitle="Real-time vehicle GPS coordinates, estimated transit timeline, and route updates"
        badge={
          <Badge variant="primary" dot>
            Student Transit
          </Badge>
        }
        actions={
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider shrink-0">Bus:</label>
            <select
              value={selectedBusId}
              onChange={(e) => {
                setCachedTelemetry(null);
                setSelectedBusId(e.target.value);
              }}
              className="flex-1 sm:flex-none w-full sm:w-auto max-w-full min-w-0 px-3 py-2 text-base sm:text-xs font-bold bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-slate-800 truncate"
            >
              {buses.map((b) => (
                <option key={b.id} value={b.id}>
                  Bus #{b.number} — {b.route || 'Campus Route'}
                </option>
              ))}
            </select>
          </div>
        }
      />

      {!health.isLive && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-3.5 sm:p-4 text-amber-950 flex items-start gap-3 shadow-2xs">
          <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-xs uppercase font-bold tracking-wider text-amber-800">
              Live Location Not Active Yet
            </p>
            <p className="text-xs sm:text-sm mt-0.5 text-slate-700 leading-relaxed">
              Bus #{currentBus?.number || '—'} is not currently broadcasting live GPS coordinates ({health.lastSeenText}). As soon as the driver or conductor starts the trip, the map will update automatically.
            </p>
          </div>
        </div>
      )}

      <Card>
        <CardHeader className="bg-slate-50/70 py-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span
              className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                health.isLive ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'
              }`}
            />
            <CardTitle className="truncate">
              Bus #{currentBus?.number || '—'} · {health.label}
            </CardTitle>
            <Badge variant={health.isLive ? 'success' : 'neutral'} className="max-w-full truncate">
              {currentBus?.route || 'Campus Route'}
            </Badge>
          </div>
          <div className="text-slate-500 font-medium text-xs tabular-nums shrink-0">
            Speed: {currentBus?.speed || 0} km/h · Updated: {health.lastSeenText}
          </div>
        </CardHeader>

        <div className="h-[320px] sm:h-[440px] relative">
          <FleetMap
            buses={currentBus ? [currentBus] : []}
            selectedBusId={currentBus?.id}
          />
        </div>
      </Card>
    </div>
  );
}

export default StudentTrack;
