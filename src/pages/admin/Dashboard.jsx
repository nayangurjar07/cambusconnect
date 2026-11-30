// src/pages/admin/Dashboard.jsx
import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Radio, Users, AlertTriangle, Bus, Route as RouteIcon,
  Clock, QrCode, Bell, LifeBuoy, Settings, ChevronDown
} from 'lucide-react';
import {
  subscribeToBuses,
  getBusesTrackingSummary,
  pollCachedBusLocation
} from '../../services/transit';
import { subscribeToStaff } from '../../services/workforce';
import FleetMap from '../../components/domain/FleetMap';
import { PageHeader } from '../../components/layout/PageHeader';
import { Card, CardBody } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';

export function AdminDashboard() {
  const navigate = useNavigate();
  const [buses, setBuses] = useState([]);
  const [staff, setStaff] = useState([]);
  const [cachedByBus, setCachedByBus] = useState({});
  const [nowTick, setNowTick] = useState(Date.now());
  const [toolsOpen, setToolsOpen] = useState(false);

  useEffect(() => {
    const unsubBuses = subscribeToBuses(setBuses);
    const unsubStaff = subscribeToStaff(setStaff);
    return () => {
      unsubBuses();
      unsubStaff();
    };
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 10000);
    return () => clearInterval(timer);
  }, []);

  const busPollKey = useMemo(() => buses.map((b) => b.id).sort().join(','), [buses]);
  useEffect(() => {
    const ids = busPollKey ? busPollKey.split(',') : [];
    if (ids.length === 0) return;
    let active = true;

    const refreshFleetCache = async () => {
      const results = await Promise.all(
        ids.map(async (id) => {
          const cached = await pollCachedBusLocation(id, false);
          return [id, cached];
        })
      );
      if (!active) return;
      setCachedByBus((prev) => {
        const next = { ...prev };
        results.forEach(([id, cached]) => {
          if (cached && cached.timestamp != null) {
            next[id] = cached;
          }
        });
        return next;
      });
    };

    refreshFleetCache();
    const timer = setInterval(refreshFleetCache, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [busPollKey]);

  const enrichedBuses = useMemo(() => {
    return buses.map((b) => {
      const cached = cachedByBus[b.id];
      const baseUpdated = typeof b.lastUpdated === 'number'
        ? b.lastUpdated
        : (b.updatedAt?.toMillis ? b.updatedAt.toMillis() : 0);
      if (cached && cached.timestamp > baseUpdated) {
        return {
          ...b,
          ...(cached.lat != null && cached.lng != null ? { location: { lat: cached.lat, lng: cached.lng } } : {}),
          speed: cached.speed ?? b.speed,
          isTracking: cached.isTracking !== undefined ? Boolean(cached.isTracking) : true,
          lastUpdated: cached.timestamp,
          activeWatchers: cached.activeWatchers ?? b.activeWatchers
        };
      }
      return b;
    });
  }, [buses, cachedByBus]);

  const trackingSummary = useMemo(() => {
    void nowTick;
    return getBusesTrackingSummary(enrichedBuses, 110);
  }, [enrichedBuses, nowTick]);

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
        subtitle="Central transit operations command, real-time telemetry health, and occupancy monitoring"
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

      {/* Prominent Alert Banner if Any Bus Live Location is Unavailable */}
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
                <strong className="text-rose-950 font-bold">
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
            Inspect Missing Buses →
          </Button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <Card>
          <CardBody className="p-3.5 sm:p-4">
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-400 block truncate">Total Fleet</span>
            <p className="text-xl sm:text-2xl font-bold tabular-nums text-slate-900 mt-1">{trackingSummary.total}</p>
            <span className="text-[11px] sm:text-xs text-slate-400 block truncate">Registered vehicles</span>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="p-3.5 sm:p-4">
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-emerald-600 block truncate">Broadcasting Live</span>
            <p className="text-xl sm:text-2xl font-bold tabular-nums text-emerald-600 mt-1">
              {trackingSummary.liveCount}
            </p>
            <span className="text-[11px] sm:text-xs text-slate-400 block truncate">Active GPS fixes</span>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="p-3.5 sm:p-4">
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-rose-600 block truncate">Unavailable</span>
            <p className="text-xl sm:text-2xl font-bold tabular-nums text-rose-600 mt-1">
              {trackingSummary.unavailableCount}
            </p>
            <span className="text-[11px] sm:text-xs text-slate-400 block truncate">Offline / Never started</span>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="p-3.5 sm:p-4">
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-400 block truncate">Riders / Crew</span>
            <p className="text-xl sm:text-2xl font-bold tabular-nums text-slate-900 mt-1 truncate">
              {totalBoarded}{' '}
              <span className="text-xs sm:text-sm font-normal text-slate-400">pax · {activeCrewCount} crew</span>
            </p>
            <span className="text-[11px] sm:text-xs text-slate-400 block truncate">Live verified passengers</span>
          </CardBody>
        </Card>
      </div>

      {/* Live Map Preview + Fleet Status Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col min-h-[300px] sm:min-h-[400px] shadow-xs">
          <div className="px-4 py-3 bg-slate-50/70 border-b border-slate-200 flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-700 truncate">
              Live Fleet Telemetry Map
            </span>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => navigate('/admin/track')}
              className="shrink-0"
            >
              Full Screen →
            </Button>
          </div>
          <div className="flex-1 min-h-[260px] sm:min-h-[350px]">
            <FleetMap buses={enrichedBuses} />
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col shadow-xs">
          <div className="px-4 py-3 bg-slate-50/70 border-b border-slate-200 flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-700 truncate">
              Bus Signal &amp; Broadcaster Status
            </span>
            <Badge variant="neutral" className="shrink-0">{enrichedBuses.length} tracked</Badge>
          </div>
          <div className="divide-y divide-slate-100 overflow-y-auto max-h-[350px]">
            {[...trackingSummary.unavailableBuses, ...trackingSummary.liveBuses].map((bus) => {
              const health = bus.trackingHealth;
              return (
                <div key={bus.id} className="p-3 sm:p-3.5 flex items-center justify-between gap-2 text-xs hover:bg-slate-50/80 transition-colors">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2">
                      <span className="font-bold text-sm text-slate-900">
                        Bus #{bus.number}
                      </span>
                      <span className="text-slate-500 truncate">{bus.route || 'No Route'}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                      {health.broadcasterLabel} · {health.lastSeenText}
                    </div>
                  </div>
                  <Badge variant={health.isLive ? 'success' : 'danger'} dot className="text-[10px] shrink-0">
                    {health.isLive ? 'LIVE' : 'UNAVAILABLE'}
                  </Badge>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export default AdminDashboard;
