// src/pages/admin/Tracking.jsx
import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  MapPin,
  Route as RouteIcon,
  Search,
  LayoutList,
  LayoutGrid,
  Map as MapIcon,
  Clock,
  Phone
} from 'lucide-react';
import { rtdb } from '../../config/firebase';
import {
  subscribeToBuses,
  subscribeToRoutes,
  subscribeToAllLiveBusesRTDB,
  pollAllCachedBusLocations,
  mergeBusWithTelemetry,
  getFleetMotionState,
  getNearestRouteStop,
  findMatchingRouteForBus,
  getBusTimestampMs,
  formatTelemetryDateTime
} from '../../services/transit';
import { subscribeToShiftConfig } from '../../services/workforce';
import TransitMap from '../../components/TransitMap';
import { PageHeader } from '../../components/layout/PageHeader';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody } from '../../components/ui/Card';
import { Modal } from '../../components/ui/Modal';

export function AdminTracking() {
  const [buses, setBuses] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [shifts, setShifts] = useState([]);
  const [cachedOverlay, setCachedOverlay] = useState({});
  const [nowTick, setNowTick] = useState(Date.now());

  // Controls
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL'); // 'ALL' | 'MOVING' | 'STOPPED' | 'OFFLINE'
  const [viewMode, setViewMode] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'grid' : 'list'
  );

  const [searchParams, setSearchParams] = useSearchParams();
  // On-demand Map & Route Modal state (0 <TransitMap /> mounted until explicitly requested)
  const [mapModalTarget, setMapModalTarget] = useState(null); // null | { mode: 'single', busId } | { mode: 'fleet' }
  const [routeModalBusId, setRouteModalBusId] = useState(null);

  useEffect(() => {
    const requestedBusId = searchParams.get('busId');
    if (requestedBusId && buses.some((b) => b.id === requestedBusId)) {
      setMapModalTarget({ mode: 'single', busId: requestedBusId });
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, buses, setSearchParams]);

  useEffect(() => {
    const unsubBuses = subscribeToBuses(setBuses);
    const unsubRoutes = subscribeToRoutes(setRoutes);
    const unsubShifts = subscribeToShiftConfig(setShifts);
    return () => {
      unsubBuses();
      unsubRoutes();
      unsubShifts();
    };
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 10000);
    return () => clearInterval(timer);
  }, []);

  // Live RTDB fleet stream (0 extra polling); single batched ?all=true fallback if RTDB unconfigured
  useEffect(() => {
    if (rtdb) {
      const unsubRtdb = subscribeToAllLiveBusesRTDB((liveMap) => {
        setCachedOverlay(liveMap || {});
      });
      return () => unsubRtdb();
    }

    let isMounted = true;
    const fetchBatchFallback = async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const fleetMap = await pollAllCachedBusLocations();
      if (isMounted && fleetMap) {
        setCachedOverlay(fleetMap);
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') fetchBatchFallback();
    };

    fetchBatchFallback();
    const timer = setInterval(fetchBatchFallback, 20000);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }

    return () => {
      isMounted = false;
      clearInterval(timer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
    };
  }, []);

  const enrichedFleet = useMemo(() => {
    void nowTick;
    return buses.map((b) => {
      const merged = mergeBusWithTelemetry(b, cachedOverlay);
      const motion = getFleetMotionState(merged);
      const nearestStop = motion.hasGps ? getNearestRouteStop(merged, routes) : null;
      const matchedRoute = findMatchingRouteForBus(merged, routes);
      const latNum = Number(merged.location?.lat);
      const lngNum = Number(merged.location?.lng);
      const coordsLabel =
        motion.hasGps && Number.isFinite(latNum) && Number.isFinite(lngNum)
          ? `${latNum.toFixed(5)}, ${lngNum.toFixed(5)}`
          : null;

      return {
        ...merged,
        trackingHealth: motion.health,
        motion,
        nearestStop,
        matchedRoute,
        coordsLabel,
        formattedUpdate: formatTelemetryDateTime(merged),
        timestampMs: getBusTimestampMs(merged)
      };
    });
  }, [buses, cachedOverlay, routes, nowTick]);

  const kpis = useMemo(() => {
    let moving = 0;
    let stopped = 0;
    let offline = 0;
    let latestTs = 0;

    enrichedFleet.forEach((b) => {
      if (b.motion.code === 'MOVING') moving += 1;
      else if (b.motion.code === 'STOPPED') stopped += 1;
      else offline += 1;
      if (b.timestampMs > latestTs) latestTs = b.timestampMs;
    });

    const latestFormatted = latestTs
      ? new Date(latestTs).toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true
        })
      : 'Awaiting Signal';

    return {
      total: enrichedFleet.length,
      moving,
      stopped,
      offline,
      stoppedOrOffline: stopped + offline,
      latestFormatted
    };
  }, [enrichedFleet]);

  const filteredFleet = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedFleet
      .filter((b) => {
        if (statusFilter !== 'ALL' && b.motion.code !== statusFilter) return false;
        if (!q) return true;
        const driverName = b.primaryDriver?.name || b.driver || '';
        return (
          String(b.number || '').toLowerCase().includes(q) ||
          String(b.registrationNumber || '').toLowerCase().includes(q) ||
          String(b.route || '').toLowerCase().includes(q) ||
          String(driverName).toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const order = { MOVING: 0, STOPPED: 1, OFFLINE: 2 };
        const diff = (order[a.motion.code] ?? 3) - (order[b.motion.code] ?? 3);
        if (diff !== 0) return diff;
        return String(a.number || '').localeCompare(String(b.number || ''), undefined, { numeric: true });
      });
  }, [enrichedFleet, statusFilter, searchQuery]);

  const activeMapBus = useMemo(() => {
    if (mapModalTarget?.mode !== 'single') return null;
    return enrichedFleet.find((b) => b.id === mapModalTarget.busId) || null;
  }, [mapModalTarget, enrichedFleet]);

  const routeModalBus = useMemo(() => {
    if (!routeModalBusId) return null;
    return enrichedFleet.find((b) => b.id === routeModalBusId) || null;
  }, [routeModalBusId, enrichedFleet]);

  const routeModalShifts = useMemo(() => {
    const ids = routeModalBus?.matchedRoute?.assignedShiftIds || [];
    if (ids.length === 0) return [];
    return ids.map((id) => shifts.find((s) => s.id === id)?.name || id.replace(/_/g, ' '));
  }, [routeModalBus, shifts]);

  const renderMotionBadge = (motion) => (
    <Badge variant={motion.variant} dot className="shrink-0">
      {motion.label}
    </Badge>
  );

  const renderLocationCell = (bus) => {
    if (!bus.motion.hasGps || bus.motion.code === 'OFFLINE') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 text-slate-500 border border-slate-200">
          No GPS Fix
        </span>
      );
    }
    return (
      <div className="min-w-0">
        {bus.nearestStop ? (
          <span className="text-xs font-medium text-slate-800 block truncate" title={bus.nearestStop.label}>
            {bus.nearestStop.label}
          </span>
        ) : null}
        {bus.coordsLabel && (
          <span className="text-[11px] font-mono text-slate-500 block truncate">
            {bus.coordsLabel}
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="max-w-7xl mx-auto space-y-4 font-sans text-slate-900">
      <PageHeader
        title="Fleet Operations & Live Telemetry"
        subtitle="Real-time RTDB fleet status roster with zero-cost on-demand OpenStreetMap drill-down"
        badge={
          <Badge variant="primary" dot>
            Live Console
          </Badge>
        }
        actions={
          <Button
            variant="outline"
            size="sm"
            icon={MapIcon}
            onClick={() => setMapModalTarget({ mode: 'fleet' })}
            className="w-full sm:w-auto"
          >
            Full Fleet Map
          </Button>
        }
      />

      {/* Top 4-Card KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card>
          <CardBody className="p-3.5 sm:p-4">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
              Total Buses
            </span>
            <p className="text-2xl font-bold font-mono text-slate-900 mt-1">{kpis.total}</p>
            <span className="text-[11px] text-slate-500 block mt-0.5">Active campus fleet</span>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="p-3.5 sm:p-4">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              Moving
            </span>
            <p className="text-2xl font-bold font-mono text-emerald-600 mt-1">{kpis.moving}</p>
            <span className="text-[11px] text-slate-500 block mt-0.5">Speed &gt; 2 km/h · Live GPS</span>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="p-3.5 sm:p-4">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-700 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              Stopped / Offline
            </span>
            <p className="text-2xl font-bold font-mono text-slate-800 mt-1">{kpis.stoppedOrOffline}</p>
            <span className="text-[11px] text-slate-500 block mt-0.5">
              {kpis.stopped} Stopped · {kpis.offline} Offline
            </span>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="p-3.5 sm:p-4">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-blue-600" />
              Last Updated
            </span>
            <p className="text-lg sm:text-xl font-bold font-mono text-slate-900 mt-1 truncate">
              {kpis.latestFormatted}
            </p>
            <span className="text-[11px] text-slate-500 block mt-0.5">Direct RTDB sync</span>
          </CardBody>
        </Card>
      </div>

      {/* Controls Bar */}
      <Card>
        <div className="p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Bus No, RTO No, Route, or Driver..."
              className="w-full pl-9 pr-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 focus:bg-white transition-all"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2">
            <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-xl">
              {[
                { key: 'ALL', label: `All (${kpis.total})` },
                { key: 'MOVING', label: `Moving (${kpis.moving})` },
                { key: 'STOPPED', label: `Stopped (${kpis.stopped})` },
                { key: 'OFFLINE', label: `Offline (${kpis.offline})` }
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                    statusFilter === tab.key
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center bg-slate-100 p-1 rounded-xl shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                  viewMode === 'list' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                }`}
                title="List Table View"
                aria-label="List Table View"
              >
                <LayoutList className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                  viewMode === 'grid' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                }`}
                title="Grid Cards View"
                aria-label="Grid Cards View"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </Card>

      {/* Fleet Status Roster (List or Grid) */}
      {filteredFleet.length === 0 ? (
        <Card>
          <CardBody className="py-12 text-center text-xs text-slate-400">
            No fleet buses match the current search or status filter.
          </CardBody>
        </Card>
      ) : viewMode === 'list' ? (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Bus No</th>
                  <th className="py-3 px-4">RTO No</th>
                  <th className="py-3 px-4">Last Update</th>
                  <th className="py-3 px-4">Speed</th>
                  <th className="py-3 px-4">Location</th>
                  <th className="py-3 px-4">Occupancy</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredFleet.map((bus) => (
                  <tr key={bus.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 whitespace-nowrap">{renderMotionBadge(bus.motion)}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="font-mono font-bold text-sm text-slate-900">Bus {bus.number}</span>
                      <span className="block text-[11px] text-slate-500 truncate max-w-[160px]">
                        {bus.route || 'Unassigned Route'}
                      </span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap font-mono text-slate-700">
                      {bus.registrationNumber || '—'}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap font-mono text-slate-600">
                      {bus.formattedUpdate}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap font-mono font-semibold text-slate-900">
                      {bus.motion.code === 'OFFLINE' ? '0' : (Number(bus.speed) || 0)} km/h
                    </td>
                    <td className="py-3 px-4 max-w-[240px]">{renderLocationCell(bus)}</td>
                    <td className="py-3 px-4 whitespace-nowrap font-mono text-slate-700">
                      <span>{bus.headcount || 0}/{bus.capacity || 45}</span>
                      {bus.dayKm != null && (
                        <span className="block text-[10px] text-slate-400">{Number(bus.dayKm).toFixed(1)} km</span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          variant="primary"
                          size="xs"
                          icon={MapIcon}
                          onClick={() => setMapModalTarget({ mode: 'single', busId: bus.id })}
                        >
                          Map
                        </Button>
                        <Button
                          variant="outline"
                          size="xs"
                          icon={RouteIcon}
                          onClick={() => setRouteModalBusId(bus.id)}
                        >
                          Route
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {filteredFleet.map((bus) => (
            <Card key={bus.id} className="hover:border-blue-300 transition-colors">
              <CardBody className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-base text-slate-900">Bus {bus.number}</span>
                      {renderMotionBadge(bus.motion)}
                    </div>
                    <span className="font-mono text-[11px] text-slate-500 block mt-0.5">
                      {bus.registrationNumber || 'No RTO Plate'}
                    </span>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-mono font-bold text-sm text-blue-700 block">
                      {bus.motion.code === 'OFFLINE' ? '0' : (Number(bus.speed) || 0)} km/h
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 block">
                      {bus.headcount || 0}/{bus.capacity || 45} pax
                      {bus.dayKm != null ? ` · ${Number(bus.dayKm).toFixed(1)} km` : ''}
                    </span>
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200/70 rounded-xl p-2.5 space-y-1.5 text-xs">
                  <div className="flex items-center gap-1.5 text-slate-600">
                    <RouteIcon className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    <span className="font-medium truncate">{bus.route || 'Unassigned Route'}</span>
                  </div>
                  <div className="flex items-start gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">{renderLocationCell(bus)}</div>
                  </div>
                  <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-200/60 text-slate-500">
                    <span className="truncate">{bus.primaryDriver?.name || bus.driver || 'No Driver'}</span>
                    <span className="font-mono shrink-0">{bus.formattedUpdate}</span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="primary"
                    size="xs"
                    icon={MapIcon}
                    onClick={() => setMapModalTarget({ mode: 'single', busId: bus.id })}
                    className="w-full"
                  >
                    Map
                  </Button>
                  <Button
                    variant="outline"
                    size="xs"
                    icon={RouteIcon}
                    onClick={() => setRouteModalBusId(bus.id)}
                    className="w-full"
                  >
                    Route
                  </Button>
                </div>
              </CardBody>
            </Card>
          ))}
        </div>
      )}

      {/* On-Demand Map Modal (only mounts <TransitMap /> while open; cleanly calls map.remove() on close) */}
      <Modal
        isOpen={Boolean(mapModalTarget)}
        onClose={() => setMapModalTarget(null)}
        size="xl"
        title={
          mapModalTarget?.mode === 'single' && activeMapBus
            ? `Live Vehicle Map — Bus ${activeMapBus.number}`
            : 'Full Fleet Live Map'
        }
        subtitle={
          mapModalTarget?.mode === 'single' && activeMapBus
            ? `${activeMapBus.registrationNumber ? activeMapBus.registrationNumber + ' · ' : ''}${activeMapBus.route || 'Campus Route'}`
            : `${kpis.moving} Moving · ${kpis.stopped} Stopped · ${kpis.offline} Offline`
        }
      >
        {mapModalTarget && (
          <div className="space-y-3">
            {mapModalTarget.mode === 'single' && activeMapBus && (
              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2.5">
                  {renderMotionBadge(activeMapBus.motion)}
                  <span className="font-mono font-bold text-slate-800">
                    {activeMapBus.motion.code === 'OFFLINE' ? '0' : (Number(activeMapBus.speed) || 0)} km/h
                  </span>
                  {activeMapBus.nearestStop ? (
                    <span className="text-slate-600 font-medium">{activeMapBus.nearestStop.label}</span>
                  ) : activeMapBus.coordsLabel ? (
                    <span className="font-mono text-slate-600">{activeMapBus.coordsLabel}</span>
                  ) : (
                    <span className="text-slate-400">No GPS Fix</span>
                  )}
                </div>
                <span className="font-mono text-[11px] text-slate-500">
                  Updated: {activeMapBus.formattedUpdate}
                </span>
              </div>
            )}

            <div className="h-[380px] sm:h-[460px] w-full">
              <TransitMap
                buses={mapModalTarget.mode === 'single' && activeMapBus ? [activeMapBus] : enrichedFleet}
                selectedBusId={mapModalTarget.mode === 'single' ? activeMapBus?.id : null}
                singleBusMode={mapModalTarget.mode === 'single'}
              />
            </div>
          </div>
        )}
      </Modal>

      {/* Route & Crew Details Modal */}
      <Modal
        isOpen={Boolean(routeModalBus)}
        onClose={() => setRouteModalBusId(null)}
        size="md"
        title={routeModalBus ? `Route & Crew — Bus ${routeModalBus.number}` : 'Route Details'}
        subtitle={routeModalBus?.matchedRoute?.name || routeModalBus?.route || 'Unassigned Route'}
      >
        {routeModalBus && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200/80">
              <div>
                <span className="text-[10px] font-bold uppercase text-slate-400 block">Primary Driver</span>
                <span className="font-semibold text-slate-900 block mt-0.5">
                  {routeModalBus.primaryDriver?.name || routeModalBus.driver || 'Unassigned'}
                </span>
                {(routeModalBus.primaryDriver?.phone || routeModalBus.phone) && (
                  <span className="font-mono text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                    <Phone className="w-3 h-3" />
                    {routeModalBus.primaryDriver?.phone || routeModalBus.phone}
                  </span>
                )}
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase text-slate-400 block">Primary Conductor</span>
                <span className="font-semibold text-slate-900 block mt-0.5">
                  {routeModalBus.primaryConductor?.name || routeModalBus.conductor || 'Unassigned'}
                </span>
                {(routeModalBus.primaryConductor?.phone || routeModalBus.conductorPhone) && (
                  <span className="font-mono text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                    <Phone className="w-3 h-3" />
                    {routeModalBus.primaryConductor?.phone || routeModalBus.conductorPhone}
                  </span>
                )}
              </div>
            </div>

            {routeModalShifts.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold text-slate-600">Active Shifts:</span>
                {routeModalShifts.map((name) => (
                  <Badge key={name} variant="primary">{name}</Badge>
                ))}
              </div>
            )}

            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-2">
                Ordered Route Stops ({routeModalBus.matchedRoute?.stops?.length || 0})
              </h4>
              {Array.isArray(routeModalBus.matchedRoute?.stops) && routeModalBus.matchedRoute.stops.length > 0 ? (
                <div className="relative pl-6 space-y-2.5 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-blue-200 max-h-64 overflow-y-auto pr-1">
                  {routeModalBus.matchedRoute.stops.map((stop, idx) => (
                    <div key={stop.id || idx} className="relative flex items-center justify-between gap-2">
                      <div className="absolute -left-6 w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center text-[10px] font-bold font-mono ring-4 ring-white">
                        {stop.sequence || idx + 1}
                      </div>
                      <div className="min-w-0">
                        <span className="font-semibold text-slate-900 block truncate">{stop.name}</span>
                        {stop.landmark && (
                          <span className="text-[11px] text-slate-500 block truncate">{stop.landmark}</span>
                        )}
                      </div>
                      <span className="font-mono text-[11px] text-slate-600 bg-slate-50 px-2 py-0.5 rounded border border-slate-200 shrink-0">
                        {stop.pickupTime || '—'}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-slate-400 italic py-3">No stops configured on this route yet.</p>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

export default AdminTracking;
