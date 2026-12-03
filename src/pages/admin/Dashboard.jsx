// src/pages/admin/Dashboard.jsx
import React, { useState, useEffect, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Radio, Users, AlertTriangle, Bus, Route as RouteIcon,
  Clock, QrCode, Bell, LifeBuoy, Settings, ChevronDown,
  Map as MapIcon, ChevronRight
} from 'lucide-react';
import { rtdb } from '../../config/firebase';
import {
  subscribeToBuses,
  subscribeToRoutes,
  getBusesTrackingSummary,
  subscribeToAllLiveBusesRTDB,
  pollAllCachedBusLocations,
  mergeBusWithTelemetry,
  getFleetMotionState,
  getNearestRouteStop,
  formatTelemetryDateTime
} from '../../services/transit';
import { subscribeToStaff } from '../../services/workforce';
import TransitMap from '../../components/TransitMap';
import { PageHeader } from '../../components/layout/PageHeader';
import { Card, CardBody } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';

export function AdminDashboard() {
  const navigate = useNavigate();
  const [buses, setBuses] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [staff, setStaff] = useState([]);
  const [cachedByBus, setCachedByBus] = useState({});
  const [nowTick, setNowTick] = useState(Date.now());
  const [toolsOpen, setToolsOpen] = useState(false);
  const [mapModalBusId, setMapModalBusId] = useState(null);

  useEffect(() => {
    const unsubBuses = subscribeToBuses(setBuses);
    const unsubRoutes = subscribeToRoutes(setRoutes);
    const unsubStaff = subscribeToStaff(setStaff);
    return () => {
      unsubBuses();
      unsubRoutes();
      unsubStaff();
    };
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 10000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (rtdb) {
      const unsubRtdb = subscribeToAllLiveBusesRTDB((liveMap) => {
        setCachedByBus(liveMap || {});
      });
      return () => unsubRtdb();
    }

    let active = true;
    const refreshFleetBatch = async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const fleetMap = await pollAllCachedBusLocations();
      if (active && fleetMap) {
        setCachedByBus(fleetMap);
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') refreshFleetBatch();
    };

    refreshFleetBatch();
    const timer = setInterval(refreshFleetBatch, 20000);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }

    return () => {
      active = false;
      clearInterval(timer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
    };
  }, []);

  const enrichedBuses = useMemo(() => {
    void nowTick;
    return buses.map((b) => {
      const merged = mergeBusWithTelemetry(b, cachedByBus);
      const motion = getFleetMotionState(merged);
      const nearestStop = motion.hasGps ? getNearestRouteStop(merged, routes) : null;
      return {
        ...merged,
        trackingHealth: motion.health,
        motion,
        nearestStop,
        formattedUpdate: formatTelemetryDateTime(merged)
      };
    });
  }, [buses, cachedByBus, routes, nowTick]);

  const trackingSummary = useMemo(() => {
    void nowTick;
    return getBusesTrackingSummary(enrichedBuses, 110);
  }, [enrichedBuses, nowTick]);

  const snapshotStats = useMemo(() => {
    let moving = 0;
    let stopped = 0;
    let offline = 0;
    enrichedBuses.forEach((b) => {
      if (b.motion.code === 'MOVING') moving += 1;
      else if (b.motion.code === 'STOPPED') stopped += 1;
      else offline += 1;
    });
    const topFive = [...enrichedBuses]
      .sort((a, b) => {
        const order = { MOVING: 0, STOPPED: 1, OFFLINE: 2 };
        return (order[a.motion.code] ?? 3) - (order[b.motion.code] ?? 3);
      })
      .slice(0, 5);
    return { moving, stopped, offline, topFive };
  }, [enrichedBuses]);

  const activeMapBus = useMemo(
    () => (mapModalBusId ? enrichedBuses.find((b) => b.id === mapModalBusId) || null : null),
    [mapModalBusId, enrichedBuses]
  );

  const activeCrewCount = useMemo(
    () => staff.filter((s) => s.status !== 'Terminated' && (s.role === 'driver' || s.role === 'conductor')).length,
    [staff]
  );

  const totalBoarded = useMemo(
    () => enrichedBuses.reduce((acc, b) => acc + (Number(b.headcount) || 0), 0),
    [enrichedBuses]
  );

  const quickModules = [
    { label: 'Scan Pass', path: '/admin/scan-pass', icon: QrCode },
    { label: 'Buses', path: '/admin/buses', icon: Bus },
    { label: 'Routes', path: '/admin/routes', icon: RouteIcon },
    { label: 'Students', path: '/admin/students', icon: Users },
    { label: 'Staff Crew', path: '/admin/staff', icon: Users },
    { label: 'Shifts', path: '/admin/shifts', icon: Clock },
    { label: 'Alerts', path: '/admin/notifications', icon: Bell },
    { label: 'Help Desk', path: '/admin/helpdesk', icon: LifeBuoy },
    { label: 'Settings', path: '/admin/settings', icon: Settings },
  ];

  return (
    <div className="max-w-7xl mx-auto space-y-4 sm:space-y-6 text-slate-900 font-sans">
      {/* Command Header */}
      <PageHeader
        title="Fleet Dispatch Overview"
        subtitle="Central transit operations command, live vehicle motion health, and occupancy monitoring"
        badge={
          <Badge
            variant={trackingSummary.liveCount > 0 ? 'success' : (trackingSummary.total === 0 ? 'neutral' : 'warning')}
            dot
          >
            {trackingSummary.liveCount > 0
              ? `${trackingSummary.liveCount} Vehicles Live`
              : (trackingSummary.total === 0 ? 'Fleet Ready' : 'Fleet Standby')}
          </Badge>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <Button
              variant="outline"
              size="sm"
              icon={Users}
              onClick={() => navigate('/admin/staff')}
              className="flex-1 sm:flex-none"
            >
              Assign Crew
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={Radio}
              onClick={() => navigate('/admin/track')}
              className="flex-1 sm:flex-none"
            >
              Live Console →
            </Button>
          </div>
        }
      />

      {/* Mobile & Tablet Quick Operations Accordion */}
      <div className="lg:hidden bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
        <button
          type="button"
          onClick={() => setToolsOpen((v) => !v)}
          className="w-full px-4 py-3 flex items-center justify-between text-left cursor-pointer hover:bg-slate-50"
        >
          <div>
            <span className="text-xs font-bold text-slate-900 block">Quick Operations & Modules</span>
            <span className="text-[11px] text-slate-500">Jump to buses, routes, shifts, scanner &amp; alerts</span>
          </div>
          <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${toolsOpen ? 'rotate-180' : ''}`} />
        </button>
        {toolsOpen && (
          <div className="px-3 pb-3 pt-2 border-t border-slate-100 grid grid-cols-3 gap-2 bg-slate-50/50">
            {quickModules.map((mod) => {
              const Icon = mod.icon;
              return (
                <button
                  key={mod.path}
                  type="button"
                  onClick={() => navigate(mod.path)}
                  className="p-2.5 bg-white border border-slate-200 rounded-xl flex flex-col items-center justify-center gap-1.5 text-center hover:border-blue-300 cursor-pointer active:scale-95 transition-all"
                >
                  <Icon className="w-4 h-4 text-blue-600 shrink-0" />
                  <span className="text-[11px] font-semibold text-slate-700 truncate w-full">{mod.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Offline Signal Banner */}
      {trackingSummary.hasUnavailableBuses && (
        <div className="bg-rose-50 border border-rose-300 rounded-2xl p-3.5 sm:p-4 text-rose-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5 text-rose-600" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="danger" dot>
                  Live Location Unavailable
                </Badge>
                <span className="text-xs font-semibold text-rose-700">
                  {trackingSummary.unavailableCount} of {trackingSummary.total} buses offline
                </span>
              </div>
              <p className="text-xs sm:text-sm mt-1 text-slate-800 break-words">
                No active GPS signal received for:{' '}
                <strong className="text-rose-950 font-bold font-mono">
                  {trackingSummary.unavailableBuses.map((b) => `Bus #${b.number}`).join(', ')}
                </strong>
              </p>
            </div>
          </div>
          <Button
            variant="danger"
            size="sm"
            onClick={() => navigate('/admin/track')}
            className="w-full sm:w-auto shrink-0"
          >
            Inspect Fleet Roster →
          </Button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <Card>
          <CardBody className="p-3.5 sm:p-4">
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-400 block truncate">Total Fleet</span>
            <p className="text-xl sm:text-2xl font-bold font-mono text-slate-900 mt-1">{trackingSummary.total}</p>
            <span className="text-[11px] sm:text-xs text-slate-400 block truncate">Registered vehicles</span>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="p-3.5 sm:p-4">
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-emerald-600 block truncate">Moving Live</span>
            <p className="text-xl sm:text-2xl font-bold font-mono text-emerald-600 mt-1">
              {snapshotStats.moving}
            </p>
            <span className="text-[11px] sm:text-xs text-slate-400 block truncate">Active GPS &gt; 2 km/h</span>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="p-3.5 sm:p-4">
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-amber-600 block truncate">Stopped / Offline</span>
            <p className="text-xl sm:text-2xl font-bold font-mono text-slate-800 mt-1">
              {snapshotStats.stopped + snapshotStats.offline}
            </p>
            <span className="text-[11px] sm:text-xs text-slate-400 block truncate">
              {snapshotStats.stopped} stopped · {snapshotStats.offline} offline
            </span>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="p-3.5 sm:p-4">
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-400 block truncate">Riders / Crew</span>
            <p className="text-xl sm:text-2xl font-bold font-mono text-slate-900 mt-1 truncate">
              {totalBoarded}{' '}
              <span className="text-xs sm:text-sm font-sans font-normal text-slate-400">pax · {activeCrewCount} crew</span>
            </p>
            <span className="text-[11px] sm:text-xs text-slate-400 block truncate">Live verified passengers</span>
          </CardBody>
        </Card>
      </div>

      {/* Live Fleet Snapshot Card + Bus Signal & Broadcaster Status */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Card className="lg:col-span-7 overflow-hidden flex flex-col">
          <div className="px-4 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-800 truncate">
                Live Fleet Snapshot
              </span>
              <div className="flex items-center gap-1.5 text-[11px]">
                <Badge variant="success" dot>{snapshotStats.moving} Moving</Badge>
                <Badge variant="warning">{snapshotStats.stopped} Stopped</Badge>
              </div>
            </div>
            <Link
              to="/admin/track"
              className="text-xs font-bold text-blue-600 hover:text-blue-700 inline-flex items-center gap-0.5 shrink-0 no-underline"
            >
              View All Buses <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="divide-y divide-slate-100 flex-1">
            {snapshotStats.topFive.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                No vehicles registered yet.
              </div>
            ) : (
              snapshotStats.topFive.map((bus) => (
                <div
                  key={bus.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-sm text-slate-900">
                        Bus {bus.number}
                      </span>
                      {bus.registrationNumber && (
                        <span className="font-mono text-[11px] text-slate-500">
                          {bus.registrationNumber}
                        </span>
                      )}
                      <Badge variant={bus.motion.variant} dot>
                        {bus.motion.label}
                      </Badge>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                      {bus.route || 'No Route'} ·{' '}
                      <span className="font-mono">
                        {bus.motion.code === 'OFFLINE' ? '0' : (Number(bus.speed) || 0)} km/h
                      </span>
                      {bus.nearestStop ? ` · ${bus.nearestStop.label}` : ''}
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    size="xs"
                    icon={MapIcon}
                    onClick={() => setMapModalBusId(bus.id)}
                    className="shrink-0"
                  >
                    Map
                  </Button>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card className="lg:col-span-5 overflow-hidden flex flex-col">
          <div className="px-4 py-3 bg-slate-50/70 border-b border-slate-200 flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-700 truncate">
              Bus Signal &amp; Broadcaster Status
            </span>
            <Badge variant="neutral" className="shrink-0 font-mono">{enrichedBuses.length} tracked</Badge>
          </div>
          <div className="divide-y divide-slate-100 overflow-y-auto max-h-[360px]">
            {[...trackingSummary.unavailableBuses, ...trackingSummary.liveBuses].map((bus) => {
              const health = bus.trackingHealth;
              return (
                <div key={bus.id} className="p-3 sm:p-3.5 flex items-center justify-between gap-2 text-xs hover:bg-slate-50/80 transition-colors">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2">
                      <span className="font-mono font-bold text-sm text-slate-900">
                        Bus #{bus.number}
                      </span>
                      <span className="text-slate-500 truncate">{bus.route || 'No Route'}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                      {health.broadcasterLabel} · <span className="font-mono">{bus.formattedUpdate}</span>
                    </div>
                  </div>
                  <Badge variant={health.isLive ? 'success' : 'danger'} dot className="text-[10px] shrink-0">
                    {health.isLive ? 'LIVE' : 'UNAVAILABLE'}
                  </Badge>
                </div>
              );
            })}
            {enrichedBuses.length === 0 && (
              <div className="py-10 text-center text-xs text-slate-400">
                No vehicles registered.
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* On-Demand Map Modal (0 <TransitMap /> instances mounted until user clicks Map) */}
      <Modal
        isOpen={Boolean(activeMapBus)}
        onClose={() => setMapModalBusId(null)}
        size="xl"
        title={activeMapBus ? `Live Bus Map — Bus ${activeMapBus.number}` : 'Live Bus Map'}
        subtitle={
          activeMapBus
            ? `${activeMapBus.registrationNumber ? activeMapBus.registrationNumber + ' · ' : ''}${activeMapBus.route || 'Campus Route'}`
            : ''
        }
      >
        {activeMapBus && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs">
              <div className="flex items-center gap-2.5">
                <Badge variant={activeMapBus.motion.variant} dot>{activeMapBus.motion.label}</Badge>
                <span className="font-mono font-bold text-slate-800">
                  {activeMapBus.motion.code === 'OFFLINE' ? '0' : (Number(activeMapBus.speed) || 0)} km/h
                </span>
              </div>
              <span className="font-mono text-[11px] text-slate-500">
                Updated: {activeMapBus.formattedUpdate}
              </span>
            </div>
            <div className="h-[380px] sm:h-[440px]">
              <TransitMap
                buses={[activeMapBus]}
                selectedBusId={activeMapBus.id}
                singleBusMode
              />
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

export default AdminDashboard;
