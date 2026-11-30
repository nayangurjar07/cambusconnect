// src/pages/student/Dashboard.jsx
import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bus, MapPin, QrCode, Map, Leaf, Package,
  ChevronRight, ChevronDown, Search, Compass, LifeBuoy,
  CheckCircle2, AlertCircle
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTenant } from '../../contexts/TenantContext';
import {
  subscribeToBus,
  subscribeToBuses,
  getStudentTripsCount,
  pollCachedBusLocation,
  getBusTrackingHealth
} from '../../services/transit';
import { subscribeToNotifications } from '../../services/communications';
import { CircularAction } from '../../components/ui/CircularAction';
import { TransitTimelineCard } from '../../components/domain/TransitTimelineCard';
import { NotificationItem } from '../../components/domain/NotificationItem';

export function StudentDashboard() {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { branding } = useTenant();
  const [assignedBus, setAssignedBus] = useState(null);
  const [cachedBusTelemetry, setCachedBusTelemetry] = useState(null);
  const [nowTick, setNowTick] = useState(Date.now());
  const [notifications, setNotifications] = useState([]);
  const [tripsCount, setTripsCount] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [showDetails, setShowDetails] = useState(false);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const firstName = profile?.name ? profile.name.split(' ')[0] : 'Student';

  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 10000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (profile?.assignedBusId) {
      const unsub = subscribeToBus(profile.assignedBusId, (busData) => {
        setAssignedBus(busData);
      }, () => {});
      return () => unsub();
    }
    const targetBusNumber = String(profile?.assignedBusNumber || profile?.busNumber || '').trim().toLowerCase();
    if (targetBusNumber) {
      const unsub = subscribeToBuses((allBuses) => {
        const match = allBuses.find(
          (b) => String(b.number || '').trim().toLowerCase() === targetBusNumber
        );
        if (match) setAssignedBus(match);
      });
      return () => unsub();
    }
  }, [profile?.assignedBusId, profile?.assignedBusNumber, profile?.busNumber]);

  const pollBusKey = assignedBus?.id || profile?.assignedBusId || '';
  useEffect(() => {
    if (!pollBusKey) return;
    let isMounted = true;
    const fetchLiveCache = async () => {
      const data = await pollCachedBusLocation(pollBusKey, false);
      if (isMounted && data && data.timestamp != null) {
        setCachedBusTelemetry(data);
      }
    };
    fetchLiveCache();
    const timer = setInterval(fetchLiveCache, 15000);
    return () => {
      isMounted = false;
      clearInterval(timer);
    };
  }, [pollBusKey]);

  useEffect(() => {
    const unsub = subscribeToNotifications((list) => {
      const routeName = (profile?.busRoute || '').trim().toLowerCase();
      const routeId = (profile?.routeId || '').trim();
      const matching = list.filter((n) => {
        if (!n.targetRouteId || n.targetRouteId === 'all') return true;
        if (routeId && n.targetRouteId === routeId) return true;
        if (routeName && n.targetRouteId.toLowerCase() === routeName) return true;
        if (routeName && (n.targetRouteName || '').trim().toLowerCase() === routeName) return true;
        return false;
      });
      setNotifications(matching.slice(0, 3));
    });
    return () => unsub();
  }, [profile?.busRoute, profile?.routeId]);

  const isPassRevoked = profile?.status === 'Revoked' || profile?.status === 'Inactive' || profile?.status === 'Suspended';
  const isPassExpired = Boolean(profile?.passValidity && !isNaN(new Date(profile.passValidity).getTime()) && new Date(profile.passValidity) < new Date());
  const isPassActive = !isPassRevoked && !isPassExpired;

  useEffect(() => {
    if (profile?.email) {
      getStudentTripsCount(profile.email).then(setTripsCount);
    }
  }, [profile?.email]);

  const co2Saved = Math.round(tripsCount * 2.3);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      navigate(`/student/search?q=${encodeURIComponent(searchQuery.trim())}`);
    } else {
      navigate('/student/search');
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5 max-w-3xl mx-auto pb-8">
      {/* Greeting Strip */}
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <div className="min-w-0 flex-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
            {greeting}
          </span>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight leading-tight truncate">
            {profile?.name || firstName}
          </h1>
        </div>
        <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-semibold shrink-0 ${
          isPassActive
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
            : 'bg-red-50 text-red-700 border-red-200'
        }`}>
          {isPassActive ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
          {isPassRevoked ? 'Pass Revoked' : isPassExpired ? 'Pass Expired' : 'Pass Active'}
        </span>
      </div>

      {/* Pill Search Bar */}
      <form onSubmit={handleSearchSubmit} className="relative">
        <div className="relative flex items-center">
          <Search className="absolute left-3.5 sm:left-4 w-4 h-4 text-slate-400 pointer-events-none" />
          <input
            type="text"
            placeholder="Search bus number, stop, or route..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-white border border-slate-200/90 rounded-full pl-10 sm:pl-11 pr-20 py-2.5 sm:py-3 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 shadow-2xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 transition-all font-medium"
          />
          <button
            type="submit"
            className="absolute right-1.5 px-3.5 sm:px-4 py-1.5 sm:py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-full text-xs font-bold shadow-xs transition-all active:scale-95 cursor-pointer"
          >
            Find
          </button>
        </div>
      </form>

      {/* Active Transit Plan Card */}
      <div className="bg-blue-600 rounded-2xl sm:rounded-3xl p-4 sm:p-5 text-white shadow-lg shadow-blue-500/20 relative overflow-hidden">
        <div className="absolute -right-8 -bottom-8 w-36 h-36 rounded-full bg-white/10 pointer-events-none" />

        <div className="flex items-start justify-between gap-3 relative z-10">
          <div className="min-w-0 flex-1 space-y-1">
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-blue-200 block truncate">
              Institutional Semester Pass
            </span>
            <h2 className="text-base sm:text-lg font-bold tracking-tight truncate">
              {profile?.busRoute || assignedBus?.route || "Campus Express"}
            </h2>
            <p className="text-xs text-blue-100 font-medium truncate">
              Pass ID: <span className="font-mono font-bold text-white">{profile?.enrollment || profile?.collegeId || "STU-2026"}</span>
            </p>
          </div>

          <Link
            to="/student/bus-pass"
            className="px-3 sm:px-3.5 py-2 rounded-xl bg-white text-blue-600 font-bold text-xs shadow-sm hover:bg-blue-50 active:scale-95 transition-all flex items-center gap-1.5 shrink-0 no-underline"
          >
            <QrCode className="w-4 h-4 shrink-0" />
            <span>Show QR</span>
          </Link>
        </div>

        <div className="mt-3.5 sm:mt-4 pt-3 border-t border-white/15 flex flex-wrap items-center justify-between gap-2 text-xs text-blue-100 relative z-10">
          <span className="truncate">Valid Until: <strong className="text-white font-semibold">{profile?.passValidity || "31 Dec 2026"}</strong></span>
          <span className="truncate">Bus Assigned: <strong className="text-white font-semibold">{assignedBus?.number || profile?.assignedBusNumber ? `Bus ${assignedBus?.number || profile?.assignedBusNumber}` : 'Unassigned'}</strong></span>
        </div>
      </div>

      {/* 4 Circular Quick Actions */}
      <div className="grid grid-cols-4 gap-2 pt-0.5 pb-1">
        <CircularAction icon={Map} label="Live Track" to="/student/track" variant="default" />
        <CircularAction icon={QrCode} label="Bus Pass" to="/student/bus-pass" variant="default" />
        <CircularAction icon={Compass} label="Routes" to="/student/search" variant="default" />
        <CircularAction icon={LifeBuoy} label="Support" to="/student/support" variant="default" />
      </div>

      {/* Ongoing Transit Run */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-0.5 gap-2">
          <h2 className="text-sm font-bold text-slate-900 tracking-tight truncate">Ongoing Transit Run</h2>
          {assignedBus && (
            <Link to="/student/track" className="text-xs font-bold text-blue-600 hover:text-blue-700 flex items-center gap-0.5 shrink-0 no-underline">
              Full Map <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          )}
        </div>

        {assignedBus ? (() => {
          const cachedMatches =
            cachedBusTelemetry &&
            (cachedBusTelemetry.busId === assignedBus.id || cachedBusTelemetry.busId === assignedBus.number) &&
            cachedBusTelemetry.timestamp >= (assignedBus.lastUpdated || 0);
          const effectiveBus = cachedMatches
            ? {
                ...assignedBus,
                ...(cachedBusTelemetry.lat != null && cachedBusTelemetry.lng != null
                  ? { location: { lat: cachedBusTelemetry.lat, lng: cachedBusTelemetry.lng } }
                  : {}),
                speed: cachedBusTelemetry.speed ?? assignedBus.speed,
                isTracking: cachedBusTelemetry.isTracking !== undefined
                  ? Boolean(cachedBusTelemetry.isTracking)
                  : true,
                lastUpdated: cachedBusTelemetry.timestamp,
                activeWatchers: cachedBusTelemetry.activeWatchers ?? assignedBus.activeWatchers
              }
            : assignedBus;
          void nowTick;
          const busHealth = getBusTrackingHealth(effectiveBus, 110);
          const isBusLive = busHealth.isLive;
          const isBusStale = busHealth.status === 'STALE';
          const computedStatus =
            effectiveBus?.status === 'Breakdown'
              ? 'Service Disrupted'
              : effectiveBus?.status === 'Delayed'
              ? 'Traffic Delay'
              : isBusLive
              ? 'Bus On Route'
              : isBusStale
              ? 'Signal Stale'
              : 'Vehicle Standby';
          return (
            <TransitTimelineCard
              bus={effectiveBus}
              fromStop={profile?.pickupStop || "Designated Stop"}
              toStop={`${branding?.name || "Campus"} Main Gate`}
              eta={effectiveBus?.eta || (isBusLive ? "Live GPS" : isBusStale ? "Reconnecting" : "Standby")}
              status={computedStatus}
              trackUrl="/student/track"
            />
          );
        })() : (
          <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 text-center text-xs text-slate-500 shadow-2xs">
            <p className="font-semibold text-slate-700">No Active Vehicle Run Assigned</p>
            <p className="text-slate-400 mt-1">When your route begins or an assigned bus goes on duty, live arrival updates will appear here.</p>
          </div>
        )}
      </div>

      {/* Collapsible Stop & Eco / Trips Summary */}
      <div className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden shadow-2xs">
        <button
          type="button"
          onClick={() => setShowDetails((v) => !v)}
          className="w-full px-3.5 sm:px-4 py-3 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-slate-50 transition-colors"
        >
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
              <MapPin className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-xs font-semibold text-slate-900 block truncate">
                Stop: {profile?.pickupStop || "Sector 3 Main Stop"}
              </span>
              <span className="text-[11px] text-slate-500 block truncate">
                {tripsCount} rides · {co2Saved} kg CO₂ saved
              </span>
            </div>
          </div>
          <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${showDetails ? 'rotate-180' : ''}`} />
        </button>

        {showDetails && (
          <div className="px-3.5 sm:px-4 pb-3.5 pt-2.5 border-t border-slate-100 space-y-2.5 bg-slate-50/60">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="bg-white border border-slate-200/80 rounded-xl p-3 flex items-center gap-2.5 min-w-0">
                <Leaf className="w-4 h-4 text-emerald-600 shrink-0" />
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block truncate">Eco Savings</span>
                  <span className="text-xs sm:text-sm font-bold text-slate-900 truncate block">{co2Saved} kg CO₂</span>
                </div>
              </div>
              <div className="bg-white border border-slate-200/80 rounded-xl p-3 flex items-center gap-2.5 min-w-0">
                <Bus className="w-4 h-4 text-blue-600 shrink-0" />
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block truncate">Total Rides</span>
                  <span className="text-xs sm:text-sm font-bold text-slate-900 truncate block">{tripsCount} trips</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Link
                to="/student/search"
                className="text-center py-2 px-3 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 no-underline truncate"
              >
                Change Stop
              </Link>
              <Link
                to="/student/lost-found"
                className="text-center py-2 px-3 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center justify-center gap-1.5 no-underline truncate"
              >
                <Package className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span className="truncate">Lost &amp; Found</span>
              </Link>
            </div>
          </div>
        )}
      </div>

      {/* Announcements */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="text-sm font-bold text-slate-900 tracking-tight">Recent Announcements</h2>
          <Link to="/student/notifications" className="text-xs font-bold text-blue-600 hover:text-blue-700 no-underline">
            View All
          </Link>
        </div>

        {notifications.length === 0 ? (
          <div className="bg-white border border-slate-200/80 rounded-2xl p-5 text-center text-xs text-slate-400 font-medium">
            No route advisories or notices right now. All buses operating normally.
          </div>
        ) : (
          <div className="space-y-2">
            {notifications.map(n => (
              <NotificationItem key={n.id} notification={n} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
