// src/pages/admin/Settings.jsx
import React, { useState, useEffect } from 'react';
import { 
  Settings as SettingsIcon, Save, Building2, Radio,
  RefreshCw, Cpu, Lock, Eye, EyeOff, CheckCircle2
} from 'lucide-react';
import { useTenant } from '../../contexts/TenantContext';
import { useToast } from '../../contexts/ToastContext';
import { saveTenantSettings, buildSubdomainUrls } from '../../services/tenants';
import {
  DEFAULT_LEAFLET_TILE_URL,
  resolveMapProvider
} from '../../utils/configVersionCache';
import {
  auth,
  db,
  doc,
  getDoc,
  getActiveTenantKey,
  PRIMARY_TENANT_SLUG,
  isDedicatedCampusFirebaseActive
} from '../../config/firebase';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { Tabs } from '../../components/ui/Tabs';
import { Badge } from '../../components/ui/Badge';
import { PageHeader } from '../../components/layout/PageHeader';
import { StudentSchemaEditor } from '../../components/domain/StudentSchemaEditor';

export function AdminSettings() {
  const { tenant, tenantKey, updateTenantBranding } = useTenant();
  const { showSuccess, showError } = useToast();

  const [activeTab, setActiveTab] = useState('general');
  const [saving, setSaving] = useState(false);

  // Form State (loaded dynamically from active Firestore tenant configuration)
  const [instituteName, setInstituteName] = useState(tenant?.branding?.name || '');
  const [shortName, setShortName] = useState(tenant?.branding?.shortName || '');
  const [primaryColor, setPrimaryColor] = useState(tenant?.branding?.colors?.primary || '#2563eb');
  const [telemetryInterval, setTelemetryInterval] = useState(
    () => String(tenant?.settings?.telemetryIntervalSec || localStorage.getItem('gps_interval') || '5')
  );
  const [lockoutMinutes, setLockoutMinutes] = useState(
    () => String(tenant?.settings?.passLockoutMinutes || localStorage.getItem('default_lockout') || '240')
  );
  const [autoVerify, setAutoVerify] = useState(
    () => tenant?.settings?.autoVerifyBoardings ?? localStorage.getItem('auto_verify_boardings') !== 'false'
  );

  // Per-Tenant Map Configuration State (stored in settings/campusProfile)
  const [mapProvider, setMapProvider] = useState(
    () => resolveMapProvider(tenant?.settings?.mapProvider || tenant?.mapProvider)
  );
  const [tileUrl, setTileUrl] = useState(
    () => tenant?.settings?.tileUrl || tenant?.tileUrl || DEFAULT_LEAFLET_TILE_URL
  );
  const [mapLat, setMapLat] = useState(() => {
    const lat = tenant?.mapCenter?.lat ?? tenant?.campusCenter?.lat;
    return lat != null ? String(lat) : '';
  });
  const [mapLng, setMapLng] = useState(() => {
    const lng = tenant?.mapCenter?.lng ?? tenant?.campusCenter?.lng;
    return lng != null ? String(lng) : '';
  });
  const [defaultZoom, setDefaultZoom] = useState(
    () => String(tenant?.settings?.defaultZoom ?? tenant?.defaultZoom ?? 13)
  );

  // Per-Tenant GPS Hardware State
  const [hwProvider, setHwProvider] = useState('traccar');
  const [hwEndpointUrl, setHwEndpointUrl] = useState('');
  const [hwApiKey, setHwApiKey] = useState('');
  const [hwClientSecret, setHwClientSecret] = useState('');
  const [showHwKey, setShowHwKey] = useState(false);
  const [showHwSecret, setShowHwSecret] = useState(false);
  const [hwConfigured, setHwConfigured] = useState(false);
  const [savingHw, setSavingHw] = useState(false);

  useEffect(() => {
    let active = true;
    const loadTrackingMeta = async () => {
      try {
        const key = getActiveTenantKey();
        const isRootCampus = !key || key === 'default' || key === PRIMARY_TENANT_SLUG || isDedicatedCampusFirebaseActive();
        const ref = isRootCampus ? doc(db, 'settings', 'tracking') : doc(db, 'tenants', key, 'settings', 'tracking');
        const snap = await getDoc(ref).catch(() => null);
        const altSnap = !snap?.exists() && !isRootCampus ? await getDoc(doc(db, 'settings', 'tracking')).catch(() => null) : null;
        const data = snap?.exists() ? snap.data() : (altSnap?.exists() ? altSnap.data() : null);
        if (active && data) {
          if (data.provider) setHwProvider(data.provider);
          if (data.endpointUrl) setHwEndpointUrl(data.endpointUrl);
          setHwConfigured(Boolean(data.apiKeyEncrypted || data.provider));
        }
      } catch {
        // ignore if not configured yet
      }
    };
    loadTrackingMeta();
    return () => { active = false; };
  }, [tenantKey]);

  const handleSaveHardware = async (e) => {
    e.preventDefault();
    if (!hwApiKey.trim()) {
      showError('Please enter your GPS Hardware API Key / Token.');
      return;
    }
    if ((hwProvider === 'traccar' || hwProvider === 'custom_api') && !hwEndpointUrl.trim()) {
      showError('Please enter your GPS gateway base URL.');
      return;
    }
    setSavingHw(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Admin authentication required');

      const res = await fetch('/api/save-settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          provider: hwProvider,
          endpointUrl: hwEndpointUrl.trim(),
          apiKey: hwApiKey.trim(),
          clientSecret: hwClientSecret.trim() || hwApiKey.trim(),
          tenantId: tenantKey
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed saving hardware GPS configuration');
      }
      setHwConfigured(true);
      setHwApiKey('');
      setHwClientSecret('');
      showSuccess('GPS Hardware gateway encrypted and saved for your campus!');
    } catch (err) {
      showError(err.message || 'Failed saving GPS Hardware config');
    } finally {
      setSavingHw(false);
    }
  };

  useEffect(() => {
    setInstituteName(tenant?.branding?.name || '');
    setShortName(tenant?.branding?.shortName || '');
    setPrimaryColor(tenant?.branding?.colors?.primary || '#2563eb');
    if (tenant?.settings?.telemetryIntervalSec) setTelemetryInterval(String(tenant.settings.telemetryIntervalSec));
    if (tenant?.settings?.passLockoutMinutes) setLockoutMinutes(String(tenant.settings.passLockoutMinutes));
    if (typeof tenant?.settings?.autoVerifyBoardings === 'boolean') {
      setAutoVerify(tenant.settings.autoVerifyBoardings);
    }
    setMapProvider(resolveMapProvider(tenant?.settings?.mapProvider || tenant?.mapProvider));
    setTileUrl(tenant?.settings?.tileUrl || tenant?.tileUrl || DEFAULT_LEAFLET_TILE_URL);
    const centerLat = tenant?.mapCenter?.lat ?? tenant?.campusCenter?.lat;
    const centerLng = tenant?.mapCenter?.lng ?? tenant?.campusCenter?.lng;
    setMapLat(centerLat != null ? String(centerLat) : '');
    setMapLng(centerLng != null ? String(centerLng) : '');
    setDefaultZoom(String(tenant?.settings?.defaultZoom ?? tenant?.defaultZoom ?? 13));
  }, [tenant]);

  const activeSubdomainInfo = buildSubdomainUrls(tenantKey);

  const handleSaveGeneral = async (e) => {
    e.preventDefault();
    setSaving(true);

    try {
      const parsedLat = Number(mapLat);
      const parsedLng = Number(mapLng);
      const parsedZoom = Number(defaultZoom) || 13;
      const validCenter =
        Number.isFinite(parsedLat) &&
        Number.isFinite(parsedLng) &&
        !(parsedLat === 0 && parsedLng === 0) &&
        parsedLat >= -90 &&
        parsedLat <= 90 &&
        parsedLng >= -180 &&
        parsedLng <= 180
          ? { lat: parsedLat, lng: parsedLng }
          : null;

      await saveTenantSettings(tenantKey, {
        name: instituteName.trim(),
        shortName: shortName.trim(),
        primaryColor,
        logoUrl: tenant?.branding?.logoUrl || '',
        telemetryIntervalSec: telemetryInterval,
        passLockoutMinutes: lockoutMinutes,
        autoVerifyBoardings: autoVerify,
        mapProvider,
        tileUrl: tileUrl.trim() || DEFAULT_LEAFLET_TILE_URL,
        mapLat: validCenter ? validCenter.lat : undefined,
        mapLng: validCenter ? validCenter.lng : undefined,
        defaultZoom: parsedZoom
      });

      if (updateTenantBranding) {
        updateTenantBranding({
          name: instituteName.trim(),
          shortName: shortName.trim(),
          mapProvider,
          tileUrl: tileUrl.trim() || DEFAULT_LEAFLET_TILE_URL,
          defaultZoom: parsedZoom,
          ...(validCenter ? { mapCenter: validCenter } : {}),
          settings: {
            mapProvider,
            tileUrl: tileUrl.trim() || DEFAULT_LEAFLET_TILE_URL,
            defaultZoom: parsedZoom
          },
          colors: {
            ...tenant?.branding?.colors,
            primary: primaryColor
          }
        });
      }

      localStorage.setItem('gps_interval', telemetryInterval);
      localStorage.setItem('default_lockout', lockoutMinutes);
      localStorage.setItem('auto_verify_boardings', String(autoVerify));

      showSuccess("Campus settings saved to database!");
    } catch (err) {
      console.error("Save error:", err);
      showError("Failed to save settings: " + err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleClearCache = () => {
    const keysToKeep = ['userRole', 'userTenantId', 'isLoggedIn', 'activeTenantKey'];
    Object.keys(localStorage).forEach(key => {
      if (!keysToKeep.includes(key)) localStorage.removeItem(key);
    });
    showSuccess("Cache cleared. Reloading...");
    setTimeout(() => window.location.reload(), 600);
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-12 font-sans">
      <PageHeader
        title="Campus System Settings"
        subtitle="Manage institute branding, fleet tracking intervals, security policies, and student import schemas"
      />

      <Tabs
        tabs={[
          { id: 'general', label: 'General & Branding' },
          { id: 'fleet', label: 'Fleet & Policy Parameters' },
          { id: 'hardware', label: 'GPS Hardware' },
          { id: 'schema', label: 'Student CSV Schema' }
        ]}
        activeTab={activeTab}
        onChange={setActiveTab}
        variant="underline"
      />

      {/* ─── TAB 1: General & Branding ─── */}
      {activeTab === 'general' && (
        <form onSubmit={handleSaveGeneral} className="space-y-5 sm:space-y-6">
          <div className="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-[0_4px_20px_rgba(0,0,0,0.04)] border border-slate-200/80 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2 min-w-0">
                <Building2 className="w-5 h-5 text-blue-600 shrink-0" />
                <h3 className="text-xs sm:text-sm font-extrabold text-slate-800 uppercase tracking-wider sm:tracking-widest truncate">
                  Campus Institutional Branding
                </h3>
              </div>
              <Badge variant="primary" dot className="shrink-0">
                Partition: {tenantKey?.toUpperCase()}
              </Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Full Institute Name"
                placeholder="Enter institution full name"
                value={instituteName}
                onChange={(e) => setInstituteName(e.target.value)}
                required
              />

              <Input
                label="Short Code / Acronym"
                placeholder="Enter short code"
                value={shortName}
                onChange={(e) => setShortName(e.target.value)}
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Brand Accent Color
                </label>
                <div className="flex items-center gap-3">
                  <input
                    type="color"
                    value={primaryColor}
                    onChange={(e) => setPrimaryColor(e.target.value)}
                    className="w-12 h-11 p-1 rounded-xl border border-slate-200 cursor-pointer bg-white"
                  />
                  <input
                    type="text"
                    value={primaryColor}
                    onChange={(e) => setPrimaryColor(e.target.value)}
                    className="flex-1 px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-800 uppercase"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Active Domain Subdomain
                </label>
                <div className="px-3.5 sm:px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-600 flex items-center justify-between gap-2 min-w-0">
                  <span className="truncate">{activeSubdomainInfo.displayHost}</span>
                  <Badge variant="success" className="shrink-0">Active</Badge>
                </div>
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <Button
              type="submit"
              variant="primary"
              size="md"
              icon={Save}
              isLoading={saving}
              className="w-full sm:w-auto rounded-2xl px-6 py-3 font-bold shadow-md shadow-blue-500/20"
            >
              Save Branding Changes
            </Button>
          </div>
        </form>
      )}

      {/* ─── TAB 2: Fleet & Policy Parameters ─── */}
      {activeTab === 'fleet' && (
        <form onSubmit={handleSaveGeneral} className="space-y-5 sm:space-y-6">
          <div className="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-[0_4px_20px_rgba(0,0,0,0.04)] border border-slate-200/80 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2 min-w-0">
                <Radio className="w-5 h-5 text-blue-600 shrink-0" />
                <h3 className="text-xs sm:text-sm font-extrabold text-slate-800 uppercase tracking-wider sm:tracking-widest truncate">
                  Live Tracking &amp; Fleet Telemetry
                </h3>
              </div>
              <span className="text-xs text-slate-400 font-semibold shrink-0">Real-Time Settings</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  GPS Broadcast Frequency
                </label>
                <select
                  value={telemetryInterval}
                  onChange={(e) => setTelemetryInterval(e.target.value)}
                  className="w-full px-3.5 sm:px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-base sm:text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                >
                  <option value="3">Every 3 seconds (High Accuracy / Fleet Live)</option>
                  <option value="5">Every 5 seconds (Recommended Default)</option>
                  <option value="10">Every 10 seconds (Bandwidth Saver)</option>
                </select>
                <p className="text-[11px] text-slate-400 mt-0.5">Defines how frequently driver GPS pings are pushed to students.</p>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  Anti-Loop Pass Lockout Duration
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    value={lockoutMinutes}
                    onChange={(e) => setLockoutMinutes(e.target.value)}
                    min="1"
                    max="1440"
                    className="w-full min-w-0 px-3.5 sm:px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-base sm:text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                  <span className="text-xs font-bold text-slate-500 shrink-0">minutes</span>
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">Prevents identical passes from being re-scanned on the same run.</p>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h4 className="text-xs font-bold text-slate-800">Auto-increment Passenger Headcount</h4>
                  <p className="text-[11px] text-slate-400 mt-0.5">Automatically increment vehicle headcount by +1 on approved QR verification.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setAutoVerify(!autoVerify)}
                  className={`w-11 h-6 flex items-center rounded-full p-1 cursor-pointer transition-colors ${autoVerify ? 'bg-blue-600' : 'bg-slate-200'}`}
                >
                  <div className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${autoVerify ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">Campus Map Viewport &amp; Provider</h4>
                  <p className="text-[11px] text-slate-400 mt-0.5">Configure campus default coordinates, zoom, and Google Maps or zero-cost OpenStreetMap rendering.</p>
                </div>
                <Badge variant={mapProvider === 'leaflet' ? 'success' : 'primary'}>
                  {mapProvider === 'leaflet' ? 'Leaflet Free' : 'Google Maps'}
                </Badge>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">Map Provider</label>
                  <select
                    value={mapProvider}
                    onChange={(e) => setMapProvider(e.target.value)}
                    className="w-full px-3.5 sm:px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-base sm:text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  >
                    <option value="google">Google Maps (Active API Key)</option>
                    <option value="leaflet">Leaflet Free (OpenStreetMap / CARTO)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">Default Zoom (1–19)</label>
                  <input
                    type="number"
                    min="1"
                    max="19"
                    value={defaultZoom}
                    onChange={(e) => setDefaultZoom(e.target.value)}
                    className="w-full px-3.5 sm:px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-base sm:text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">Map Center Latitude</label>
                  <input
                    type="number"
                    step="any"
                    placeholder="e.g. 22.7196"
                    value={mapLat}
                    onChange={(e) => setMapLat(e.target.value)}
                    className="w-full px-3.5 sm:px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-base sm:text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">Map Center Longitude</label>
                  <input
                    type="number"
                    step="any"
                    placeholder="e.g. 75.8577"
                    value={mapLng}
                    onChange={(e) => setMapLng(e.target.value)}
                    className="w-full px-3.5 sm:px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-base sm:text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>
              </div>

              {mapProvider === 'leaflet' && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">Leaflet Raster Tile URL</label>
                  <input
                    type="url"
                    value={tileUrl}
                    onChange={(e) => setTileUrl(e.target.value)}
                    placeholder={DEFAULT_LEAFLET_TILE_URL}
                    className="w-full px-3.5 sm:px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-100">
              <div className="flex items-center gap-2 p-3 bg-blue-50 rounded-xl border border-blue-200">
                <Cpu className="w-4 h-4 text-blue-600 shrink-0" />
                <p className="text-xs text-blue-800">
                  Using dedicated vehicle GPS devices instead of driver phones? Configure your gateway under the <strong>GPS Hardware</strong> tab and assign Tracker IDs in <strong>Fleet → Buses</strong>.
                </p>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <h4 className="text-xs font-bold text-slate-800">Clear Local Application Cache</h4>
              <p className="text-[11px] text-slate-400 mt-0.5">Resets cached routes, stops, and localized storage tokens without affecting cloud records.</p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              icon={RefreshCw}
              onClick={handleClearCache}
              className="rounded-2xl w-full sm:w-auto shrink-0"
            >
              Clear Cache
            </Button>
          </div>

          <div className="flex justify-end pt-1">
            <Button
              type="submit"
              variant="primary"
              size="md"
              icon={Save}
              isLoading={saving}
              className="w-full sm:w-auto rounded-2xl px-6 py-3 font-bold shadow-md shadow-blue-500/20"
            >
              Save Policy Parameters
            </Button>
          </div>
        </form>
      )}

      {/* ─── TAB 3: Per-Tenant GPS Hardware Integration ─── */}
      {activeTab === 'hardware' && (
        <form onSubmit={handleSaveHardware} className="space-y-5">
          <div className="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-[0_4px_20px_rgba(0,0,0,0.04)] border border-slate-200/80 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2 min-w-0">
                <Cpu className="w-5 h-5 text-blue-600 shrink-0" />
                <h3 className="text-xs sm:text-sm font-extrabold text-slate-800 uppercase tracking-wider sm:tracking-widest truncate">
                  Campus GPS Hardware Gateway
                </h3>
              </div>
              <Badge variant={hwConfigured ? 'success' : 'neutral'} dot>
                {hwConfigured ? 'Gateway Configured' : 'Not Configured'}
              </Badge>
            </div>

            <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-xl flex items-start gap-3">
              <Lock className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <p className="text-xs text-blue-800 leading-relaxed min-w-0">
                Connect dedicated OBD/AIS-140/Teltonika GPS trackers for buses that do not rely on driver phone sharing.
                Credentials are encrypted at rest inside your campus database and never shown to students or drivers.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">GPS Hardware Provider</label>
                <select
                  value={hwProvider}
                  onChange={(e) => setHwProvider(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-base sm:text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                >
                  <option value="traccar">Traccar / Open-Source GPS Server</option>
                  <option value="mapmyindia">MapmyIndia / Mappls Intouch</option>
                  <option value="custom_api">Custom REST GPS API</option>
                </select>
              </div>

              {(hwProvider === 'traccar' || hwProvider === 'custom_api') && (
                <Input
                  label={hwProvider === 'traccar' ? 'Traccar Server URL' : 'GPS Endpoint URL (use {deviceId})'}
                  type="url"
                  placeholder={
                    hwProvider === 'traccar'
                      ? 'https://gps.yourcampus.edu'
                      : 'https://gps-api.vendor.com/v1/location?deviceId={deviceId}'
                  }
                  value={hwEndpointUrl}
                  onChange={(e) => setHwEndpointUrl(e.target.value)}
                  required
                />
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  {hwProvider === 'mapmyindia' ? 'Client ID / API Key' : 'API Bearer Token / Key'}
                </label>
                <div className="relative">
                  <input
                    type={showHwKey ? 'text' : 'password'}
                    value={hwApiKey}
                    onChange={(e) => setHwApiKey(e.target.value)}
                    placeholder={hwConfigured ? 'Enter new key to rotate' : 'Enter API key / token'}
                    className="w-full px-3.5 py-2.5 pr-11 bg-white border border-slate-200 rounded-xl text-base sm:text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowHwKey((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showHwKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {hwProvider === 'mapmyindia' && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">Client Secret</label>
                  <div className="relative">
                    <input
                      type={showHwSecret ? 'text' : 'password'}
                      value={hwClientSecret}
                      onChange={(e) => setHwClientSecret(e.target.value)}
                      placeholder="Enter client secret"
                      className="w-full px-3.5 py-2.5 pr-11 bg-white border border-slate-200 rounded-xl text-base sm:text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowHwSecret((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showHwSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-100">
              <Button
                type="submit"
                variant="primary"
                size="md"
                icon={hwConfigured ? CheckCircle2 : Save}
                isLoading={savingHw}
                className="w-full sm:w-auto rounded-2xl px-6 font-bold shadow-md shadow-blue-500/20"
              >
                Save GPS Hardware Config
              </Button>
            </div>
          </div>
        </form>
      )}

      {/* ─── TAB 4: Student CSV Schema ─── */}
      {activeTab === 'schema' && (
        <StudentSchemaEditor />
      )}
    </div>
  );
}
