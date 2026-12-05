// src/pages/student/Track.jsx
import React, { useState, useEffect, useMemo } from 'react';
import { AlertCircle, MapPin, Clock, Gauge, Bus } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  subscribeToBus,
  subscribeToBuses,
  subscribeToRoutes,
  subscribeToLiveBusRTDB,
  mergeBusWithTelemetry,
  getFleetMotionState,
  getNearestRouteStop,
  formatTelemetryDateTime
} from '../../services/transit';
import TransitMap from '../../components/TransitMap';
import { PageHeader } from '../../components/layout/PageHeader';
import { Card, CardHeader, CardTitle } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { SosEmergencyButton } from '../../components/domain/SosEmergencyButton';

export function StudentTrack() {
  const { user } = useAuth();
  const [buses, setBuses] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [selectedBusId, setSelectedBusId] = useState('');
  const [rtdbTelemetry, setRtdbTelemetry] = useState(null);
  const [nowTick, setNowTick] = useState(Date.now());

  const assignedBusId = String(user?.assignedBusId || user?.busId || '').trim();
  const assignedBusNumber = String(user?.assignedBusNumber || user?.busNumber || user?.assignedBus || '').trim().toLowerCase();

  useEffect(() => {
    const unsubRoutes = subscribeToRoutes(setRoutes);
    return () => unsubRoutes();
  }, []);

  // Subscribe ONLY to assigned bus doc when assignedBusId exists
  useEffect(() => {
    if (assignedBusId) {
      setSelectedBusId(assignedBusId);
      const unsub = subscribeToBus(
        assignedBusId,
        (busData) => {
          setBuses(busData ? [busData] : []);
        },
        () => {}
      );
      return () => unsub();
    }

    const unsub = subscribeToBuses((list) => {
      setBuses(list);
      if (!selectedBusId && list.length > 0) {
        const studentBus = list.find(
          (b) => assignedBusNumber && String(b.number || '').trim().toLowerCase() === assignedBusNumber
        );
        setSelectedBusId(studentBus ? studentBus.id : list[0].id);
      }
    });
    return () => unsub();
  }, [assignedBusId, assignedBusNumber, selectedBusId]);

  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 10000);
    return () => clearInterval(timer);
  }, []);

  // Direct RTDB live telemetry listener (auto-detaches when tab hidden; zero /api/bus-location polls)
  useEffect(() => {
    if (!selectedBusId) return;
    setRtdbTelemetry(null);
    const unsub = subscribeToLiveBusRTDB(selectedBusId, (liveData) => {
      setRtdbTelemetry(liveData);
    });
    return () => unsub();
  }, [selectedBusId]);

  const currentBus = useMemo(() => {
    const base = buses.find((b) => b.id === selectedBusId) || buses[0] || null;
    if (!base) return null;
    const overlay = rtdbTelemetry ? { [base.id]: rtdbTelemetry, [base.number]: rtdbTelemetry } : {};
    return mergeBusWithTelemetry(base, overlay);
  }, [buses, selectedBusId, rtdbTelemetry]);

  const motion = useMemo(() => {
    void nowTick;
    return getFleetMotionState(currentBus);
  }, [currentBus, nowTick]);

  const nearestStop = useMemo(
    () => (motion.hasGps ? getNearestRouteStop(currentBus, routes) : null),
    [currentBus, routes, motion.hasGps]
  );

  const formattedUpdated = useMemo(() => formatTelemetryDateTime(currentBus), [currentBus, nowTick]);

  const coordsLabel = useMemo(() => {
    const lat = Number(currentBus?.location?.lat);
    const lng = Number(currentBus?.location?.lng);
    if (!motion.hasGps || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  }, [currentBus, motion.hasGps]);

  return (
    <div className="max-w-4xl mx-auto space-y-4 font-sans text-slate-900">
      <PageHeader
        title="Track Your Campus Bus"
        subtitle="Real-time vehicle GPS coordinates, route stops, and live motion status"
        badge={
          <Badge variant="primary" dot>
            Student Transit
          </Badge>
        }
        actions={
          <div className="flex flex-wrap items-center justify-end gap-2 w-full sm:w-auto">
            {!assignedBusId && buses.length > 1 ? (
              <div className="flex items-center gap-2 flex-1 sm:flex-initial min-w-0">
                <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider shrink-0">Bus:</label>
                <select
                  value={selectedBusId}
                  onChange={(e) => {
                    setRtdbTelemetry(null);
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
            ) : currentBus ? (
              <Badge variant="neutral" className="font-mono text-xs">
                Bus #{currentBus.number}
              </Badge>
            ) : null}

            <SosEmergencyButton variant="compact" activeBus={currentBus} />
          </div>
        }
      />

      {motion.code === 'OFFLINE' && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-3.5 sm:p-4 text-amber-950 flex items-start gap-3 shadow-2xs">
          <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-xs uppercase font-bold tracking-wider text-amber-800">
              Live Location Not Active Yet
            </p>
            <p className="text-xs sm:text-sm mt-0.5 text-slate-700 leading-relaxed">
              <span className="font-mono font-semibold">Bus #{currentBus?.number || '—'}</span> is not currently broadcasting live GPS coordinates ({motion.health.lastSeenText}). As soon as the trip starts, the map will update automatically.
            </p>
          </div>
        </div>
      )}

      {/* Compact Live Telemetry Strip */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3 sm:px-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs shadow-2xs">
        <div className="min-w-0">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Status</span>
          <div className="mt-1">
            <Badge variant={motion.variant} dot>{motion.label}</Badge>
          </div>
        </div>

        <div className="min-w-0">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
            <Bus className="w-3 h-3 text-blue-600" /> Bus No
          </span>
          <span className="font-mono font-bold text-sm text-slate-900 block mt-0.5 truncate">
            {currentBus?.number ? `Bus ${currentBus.number}` : '—'}
          </span>
        </div>

        <div className="min-w-0">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">RTO No</span>
          <span className="font-mono font-semibold text-slate-800 block mt-0.5 truncate">
            {currentBus?.registrationNumber || '—'}
          </span>
        </div>

        <div className="min-w-0">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
            <Gauge className="w-3 h-3 text-blue-600" /> Speed
          </span>
          <span className="font-mono font-bold text-slate-900 block mt-0.5">
            {motion.code === 'OFFLINE' ? '0' : (Number(currentBus?.speed) || 0)} km/h
          </span>
        </div>

        <div className="min-w-0">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
            <Clock className="w-3 h-3 text-slate-400" /> Last Updated
          </span>
          <span className="font-mono font-medium text-slate-700 block mt-0.5 truncate">
            {formattedUpdated}
          </span>
        </div>

        <div className="min-w-0 col-span-2 sm:col-span-1">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
            <MapPin className="w-3 h-3 text-blue-600" /> Nearest Stop
          </span>
          <span className="font-medium text-slate-800 block mt-0.5 truncate" title={nearestStop?.label || coordsLabel || ''}>
            {nearestStop ? nearestStop.label : (coordsLabel ? <span className="font-mono text-[11px]">{coordsLabel}</span> : 'No GPS Fix')}
          </span>
        </div>
      </div>

      {/* Default Immediately Open Live Map */}
      <Card>
        <CardHeader className="bg-slate-50/70 py-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span
              className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                motion.code === 'MOVING' ? 'bg-emerald-500 animate-pulse' : motion.code === 'STOPPED' ? 'bg-amber-500' : 'bg-rose-500'
              }`}
            />
            <CardTitle className="truncate">
              <span className="font-mono">Bus #{currentBus?.number || '—'}</span> · {motion.label}
            </CardTitle>
            <Badge variant="neutral" className="max-w-full truncate">
              {currentBus?.route || 'Campus Route'}
            </Badge>
          </div>
          <div className="text-slate-500 font-medium text-xs tabular-nums shrink-0 font-mono">
            {motion.health.lastSeenText}
          </div>
        </CardHeader>

        <div className="h-[340px] sm:h-[460px] relative">
          <TransitMap
            buses={currentBus ? [currentBus] : []}
            selectedBusId={currentBus?.id}
            singleBusMode
          />
        </div>
      </Card>
    </div>
  );
}

export default StudentTrack;
