// src/components/TransitMap.jsx
import React, { useEffect, useRef, useState, useMemo } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Maximize2,
  Navigation,
  AlertTriangle,
  Clock,
  Plus,
  Minus
} from 'lucide-react';
import { useTenant } from '../contexts/TenantContext';
import { getBusTrackingHealth } from '../services/transit';
import {
  DEFAULT_LEAFLET_TILE_URL,
  getDefaultNeutralMapCenter,
  resolveMapProvider
} from '../utils/configVersionCache';

const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';
const CARTO_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions" target="_blank" rel="noopener noreferrer">CARTO</a>';

function getTileLayerOptions(url) {
  const isCarto = String(url || '').toLowerCase().includes('cartocdn.com');
  const usesSubdomains = String(url || '').includes('{s}');
  return {
    attribution: isCarto ? CARTO_ATTRIBUTION : OSM_ATTRIBUTION,
    ...(usesSubdomains ? { subdomains: 'abcd' } : {}),
    maxZoom: 19
  };
}

function escapeHtml(unsafe) {
  return String(unsafe ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function hasValidCoords(bus) {
  if (!bus?.location) return false;
  const lat = typeof bus.location.lat === 'number' ? bus.location.lat : parseFloat(bus.location.lat);
  const lng = typeof bus.location.lng === 'number' ? bus.location.lng : parseFloat(bus.location.lng);
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    !(lat === 0 && lng === 0) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

function getMarkerVisualTheme(status, isSelected) {
  const dotColor = status === 'LIVE' ? '#10b981' : (status === 'STALE' ? '#f59e0b' : '#ef4444');
  const bg = isSelected ? '#1E40AF' : '#2563EB';
  return { dotColor, bg };
}

function buildBusIcon(busNumber, status, isSelected) {
  const safeNum = escapeHtml(busNumber || '—');
  const { dotColor, bg } = getMarkerVisualTheme(status, isSelected);
  const ring = isSelected
    ? 'box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.28), 0 8px 18px rgba(15, 23, 42, 0.25); transform: scale(1.06);'
    : 'box-shadow: 0 4px 12px rgba(15, 23, 42, 0.22);';

  const html = `
    <div style="display:flex;flex-direction:column;align-items:center;pointer-events:auto;">
      <div style="
        display:inline-flex;
        align-items:center;
        gap:5px;
        background:${bg};
        color:#ffffff;
        border:2px solid #ffffff;
        border-radius:10px;
        padding:3px 8px;
        ${ring}
        font-family:'JetBrains Mono', ui-monospace, monospace;
        font-weight:700;
        font-size:11px;
        line-height:1.2;
        white-space:nowrap;
      ">
        <span style="width:7px;height:7px;border-radius:9999px;background:${dotColor};border:1px solid #ffffff;flex-shrink:0;"></span>
        <span>#${safeNum}</span>
      </div>
      <div style="
        width:0;height:0;
        border-left:6px solid transparent;
        border-right:6px solid transparent;
        border-top:7px solid ${bg};
        margin-top:-1px;
        filter:drop-shadow(0 2px 2px rgba(15,23,42,0.2));
      "></div>
    </div>
  `;

  return L.divIcon({
    className: 'cambus-bus-marker-icon',
    html,
    iconSize: [72, 34],
    iconAnchor: [36, 34],
    popupAnchor: [0, -34]
  });
}

function buildCampusIcon(label) {
  const safeLabel = escapeHtml(label || 'Campus');
  const html = `
    <div title="${safeLabel}" style="display:flex;flex-direction:column;align-items:center;">
      <div style="
        width:26px;height:26px;border-radius:9999px;
        background:#0F172A;border:2.5px solid #ffffff;
        box-shadow:0 3px 10px rgba(15,23,42,0.28);
        display:flex;align-items:center;justify-content:center;color:#ffffff;
        font-family:'Inter',sans-serif;font-size:11px;font-weight:800;
      ">C</div>
    </div>
  `;
  return L.divIcon({
    className: 'cambus-campus-marker-icon',
    html,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
    popupAnchor: [0, -14]
  });
}

function buildGoogleBusIcon(busNumber, status, isSelected) {
  const rawLabel = `#${String(busNumber || '—')}`;
  const safeLabel = escapeHtml(rawLabel);
  const { dotColor, bg } = getMarkerVisualTheme(status, isSelected);
  const pillWidth = Math.max(66, Math.min(132, 32 + rawLabel.length * 7));
  const pillHeight = 25;
  const totalWidth = pillWidth + 6;
  const totalHeight = pillHeight + 11;
  const centerX = totalWidth / 2;
  const ringSvg = isSelected
    ? `<rect x="1" y="1" width="${totalWidth - 2}" height="${pillHeight + 2}" rx="11" fill="none" stroke="rgba(37,99,235,0.35)" stroke-width="2" />`
    : '';

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="${totalHeight}" viewBox="0 0 ${totalWidth} ${totalHeight}">
      ${ringSvg}
      <rect x="3" y="2" width="${pillWidth}" height="${pillHeight}" rx="9" fill="${bg}" stroke="#ffffff" stroke-width="2" />
      <circle cx="14" cy="${2 + pillHeight / 2}" r="4" fill="${dotColor}" stroke="#ffffff" stroke-width="1" />
      <text x="${22 + (pillWidth - 22) / 2}" y="${2 + pillHeight / 2 + 4}" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" font-weight="700" fill="#ffffff">${safeLabel}</text>
      <polygon points="${centerX - 6},${pillHeight + 1} ${centerX + 6},${pillHeight + 1} ${centerX},${totalHeight - 1}" fill="${bg}" />
    </svg>
  `.trim();

  return {
    url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
    scaledSize: new window.google.maps.Size(totalWidth, totalHeight),
    anchor: new window.google.maps.Point(centerX, totalHeight - 1)
  };
}

function buildGoogleCampusIcon() {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">
      <circle cx="14" cy="14" r="12" fill="#0F172A" stroke="#ffffff" stroke-width="2.5" />
      <text x="14" y="18" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="12" font-weight="800" fill="#ffffff">C</text>
    </svg>
  `.trim();

  return {
    url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
    scaledSize: new window.google.maps.Size(28, 28),
    anchor: new window.google.maps.Point(14, 14)
  };
}

function buildLeafletSosIcon() {
  const html = `
    <div style="display:flex;flex-direction:column;align-items:center;pointer-events:auto;">
      <div style="
        display:inline-flex;align-items:center;gap:4px;
        background:#e11d48;color:#ffffff;
        border:2px solid #ffffff;border-radius:9999px;
        padding:4px 9px;
        box-shadow:0 0 0 6px rgba(225,29,72,0.28), 0 6px 14px rgba(15,23,42,0.28);
        font-family:'JetBrains Mono', monospace;font-weight:800;font-size:11px;line-height:1.1;
      ">
        <span style="width:7px;height:7px;border-radius:9999px;background:#ffffff;"></span>
        <span>SOS</span>
      </div>
      <div style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:7px solid #e11d48;margin-top:-1px;"></div>
    </div>
  `;
  return L.divIcon({
    className: 'cambus-sos-marker-icon',
    html,
    iconSize: [64, 34],
    iconAnchor: [32, 34],
    popupAnchor: [0, -34]
  });
}

function buildGoogleSosIcon() {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="66" height="36" viewBox="0 0 66 36">
      <rect x="3" y="2" width="60" height="24" rx="12" fill="#e11d48" stroke="#ffffff" stroke-width="2" />
      <circle cx="15" cy="14" r="3.5" fill="#ffffff" />
      <text x="38" y="18" text-anchor="middle" font-family="ui-monospace, monospace" font-size="11" font-weight="800" fill="#ffffff">SOS</text>
      <polygon points="27,25 39,25 33,35" fill="#e11d48" />
    </svg>
  `.trim();
  return {
    url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
    scaledSize: new window.google.maps.Size(66, 36),
    anchor: new window.google.maps.Point(33, 35)
  };
}

function createSosPopupHTML(sosMarker) {
  if (!sosMarker) return '';
  const lat = Number(sosMarker.lat);
  const lng = Number(sosMarker.lng);
  const safeName = escapeHtml(sosMarker.userName || 'Emergency SOS');
  const safeRole = escapeHtml(sosMarker.role || 'student');
  const safeBus = escapeHtml(sosMarker.busNumber || 'Unassigned');
  const safePhone = escapeHtml(sosMarker.phone || 'Not listed');
  const sourceLabel = sosMarker.locationSource === 'device_gps'
    ? 'Live Phone GPS'
    : sosMarker.locationSource === 'bus_rtdb_fallback'
    ? 'Bus RTDB Fallback'
    : 'GPS';
  return `
    <div style="font-family:'Inter',sans-serif;font-size:12px;min-width:190px;max-width:230px;color:#0f172a;">
      <div style="border-bottom:1px solid #fecdd3;padding-bottom:5px;margin-bottom:6px;display:flex;justify-content:space-between;align-items:center;">
        <span style="font-weight:800;color:#be123c;">EMERGENCY SOS</span>
        <span style="font-size:10px;font-weight:700;background:#fff1f2;color:#be123c;padding:2px 6px;border-radius:6px;text-transform:uppercase;">${safeRole}</span>
      </div>
      <div style="display:flex;flex-direction:column;gap:3px;font-size:11.5px;color:#334155;">
        <div><strong style="color:#0f172a;">Sender:</strong> ${safeName}</div>
        <div><strong style="color:#0f172a;">Bus:</strong> <span style="font-family:'JetBrains Mono',monospace;font-weight:700;">#${safeBus}</span></div>
        <div><strong style="color:#0f172a;">Phone:</strong> <span style="font-family:'JetBrains Mono',monospace;">${safePhone}</span></div>
        <div><strong style="color:#0f172a;">Source:</strong> ${escapeHtml(sourceLabel)}</div>
        <div><strong style="color:#0f172a;">Coords:</strong> <span style="font-family:'JetBrains Mono',monospace;font-size:10.5px;">${lat.toFixed(5)}, ${lng.toFixed(5)}</span></div>
      </div>
    </div>
  `;
}

function createPopupHTML(bus, health, lat, lng) {
  if (!bus) return '';
  const liveBadge = health?.isLive
    ? '<span style="font-size:10px;font-weight:700;padding:2px 7px;border-radius:6px;background:#ecfdf5;color:#047857;border:1px solid #a7f3d0;">LIVE</span>'
    : health?.status === 'STALE'
    ? '<span style="font-size:10px;font-weight:700;padding:2px 7px;border-radius:6px;background:#fffbeb;color:#b45309;border:1px solid #fde68a;">STALE</span>'
    : '<span style="font-size:10px;font-weight:700;padding:2px 7px;border-radius:6px;background:#fff1f2;color:#be123c;border:1px solid #fecdd3;">OFFLINE</span>';

  const safeBusNum = escapeHtml(bus.number || '—');
  const safeReg = escapeHtml(bus.registrationNumber || '');
  const safeRoute = escapeHtml(bus.route || 'Campus Route');
  const safeBroadcaster = escapeHtml(health?.broadcasterLabel || 'Unassigned');
  const safeSpeed = Number(bus.speed) || 0;
  const safeHeadcount = Number(bus.headcount) || 0;
  const safeCapacity = Number(bus.capacity) || 45;
  const safeLastSeen = escapeHtml(health?.lastSeenText || 'Unknown');
  const safeCoords = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;

  return `
    <div style="font-family:'Inter',sans-serif;font-size:12px;min-width:195px;max-width:230px;color:#0f172a;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;border-bottom:1px solid #e2e8f0;padding-bottom:6px;margin-bottom:7px;">
        <div>
          <span style="font-family:'JetBrains Mono',monospace;font-weight:700;font-size:13px;color:#1e40af;">Bus #${safeBusNum}</span>
          ${safeReg ? `<span style="display:block;font-family:'JetBrains Mono',monospace;font-size:10px;color:#64748b;">${safeReg}</span>` : ''}
        </div>
        ${liveBadge}
      </div>
      <div style="display:flex;flex-direction:column;gap:4px;color:#334155;font-size:11.5px;">
        <div><strong style="color:#0f172a;">Route:</strong> ${safeRoute}</div>
        <div><strong style="color:#0f172a;">Source:</strong> ${safeBroadcaster}</div>
        <div><strong style="color:#0f172a;">Speed:</strong> <span style="font-family:'JetBrains Mono',monospace;font-weight:600;">${safeSpeed} km/h</span></div>
        <div><strong style="color:#0f172a;">Load:</strong> <span style="font-family:'JetBrains Mono',monospace;font-weight:600;">${safeHeadcount}/${safeCapacity}</span></div>
        <div><strong style="color:#0f172a;">GPS:</strong> <span style="font-family:'JetBrains Mono',monospace;font-size:10.5px;color:#475569;">${safeCoords}</span></div>
        <div style="padding-top:4px;border-top:1px solid #f1f5f9;font-size:10.5px;color:#64748b;">
          Updated: ${safeLastSeen}
        </div>
      </div>
    </div>
  `;
}

/**
 * TransitMap
 * Multi-tenant map reading mapProvider, tileUrl, mapCenter & defaultZoom dynamically from TenantContext.
 * Defaults to Google Maps (via lazy-loaded googleMaps.js) with automatic OpenStreetMap Leaflet fallback.
 */
export function TransitMap({
  buses = [],
  selectedBusId = null,
  selectedBus = null,
  onSelectBus = null,
  singleBusMode = false,
  sosMarker = null,
  className = ''
}) {
  const { tenant } = useTenant();

  const mapProvider = useMemo(
    () => resolveMapProvider(tenant?.settings?.mapProvider || tenant?.mapProvider),
    [tenant]
  );

  const tileUrl = useMemo(() => {
    const raw = String(tenant?.settings?.tileUrl || tenant?.tileUrl || '').trim();
    return raw || DEFAULT_LEAFLET_TILE_URL;
  }, [tenant]);

  const configuredCenter = useMemo(() => {
    const c = tenant?.mapCenter || tenant?.campusCenter;
    const lat = Number(c?.lat);
    const lng = Number(c?.lng);
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      !(lat === 0 && lng === 0) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180
    ) {
      return { lat, lng, isConfigured: true };
    }
    return null;
  }, [tenant]);

  const validSosCoords = useMemo(() => {
    const lat = Number(sosMarker?.lat);
    const lng = Number(sosMarker?.lng);
    if (
      sosMarker &&
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      !(lat === 0 && lng === 0) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180
    ) {
      return { lat, lng };
    }
    return null;
  }, [sosMarker]);

  const defaultCenter = useMemo(() => {
    if (validSosCoords) {
      return { lat: validSosCoords.lat, lng: validSosCoords.lng, isConfigured: true };
    }
    if (configuredCenter) return configuredCenter;
    const firstLive = buses.find((b) => hasValidCoords(b));
    if (firstLive) {
      return {
        lat: Number(firstLive.location.lat),
        lng: Number(firstLive.location.lng),
        isConfigured: false
      };
    }
    const neutral = getDefaultNeutralMapCenter();
    return { lat: neutral.lat, lng: neutral.lng, isConfigured: !neutral.isFallbackCentroid };
  }, [configuredCenter, buses]);

  const defaultZoom = useMemo(() => {
    const rawZoom = Number(tenant?.settings?.defaultZoom ?? tenant?.defaultZoom);
    if (Number.isFinite(rawZoom) && rawZoom >= 1 && rawZoom <= 19) {
      return Math.round(rawZoom);
    }
    if (configuredCenter || buses.some((b) => hasValidCoords(b))) return 13;
    return 5;
  }, [tenant, configuredCenter, buses]);

  const containerRef = useRef(null);

  // Leaflet refs
  const mapRef = useRef(null);
  const tileLayerRef = useRef(null);
  const markersRef = useRef({});
  const campusMarkerRef = useRef(null);
  const sosLeafletMarkerRef = useRef(null);
  const initialFocusAppliedRef = useRef(null);

  // Google Maps refs (strictly lazy-initialized ONLY when mapProvider === 'google')
  const [googleReady, setGoogleReady] = useState(false);
  const [googleError, setGoogleError] = useState(null);
  const gMapRef = useRef(null);
  const gMarkersRef = useRef({});
  const gCampusMarkerRef = useRef(null);
  const gSosMarkerRef = useRef(null);
  const gInfoWindowRef = useRef(null);
  const gInitialFocusAppliedRef = useRef(null);
  const gOpenInfoBusIdRef = useRef(null);

  const effectiveProvider = mapProvider === 'google' && !googleError ? 'google' : 'leaflet';

  const onSelectBusRef = useRef(onSelectBus);
  useEffect(() => {
    onSelectBusRef.current = onSelectBus;
  }, [onSelectBus]);

  const activeSelectedBus = useMemo(() => {
    if (selectedBus) return selectedBus;
    if (selectedBusId) {
      return buses.find((b) => b.id === selectedBusId) || null;
    }
    return null;
  }, [selectedBus, selectedBusId, buses]);

  const activeSelectedBusId = activeSelectedBus?.id || selectedBusId;

  // ========================================================================
  // PROVIDER A: LEAFLET (OPENSTREETMAP / CUSTOM TILE URL OR FALLBACK)
  // ========================================================================
  useEffect(() => {
    if (effectiveProvider !== 'leaflet') return;
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const map = L.map(container, {
      center: [defaultCenter.lat, defaultCenter.lng],
      zoom: defaultZoom,
      zoomControl: false,
      attributionControl: true
    });

    tileLayerRef.current = L.tileLayer(tileUrl, getTileLayerOptions(tileUrl)).addTo(map);

    campusMarkerRef.current = L.marker([defaultCenter.lat, defaultCenter.lng], {
      icon: buildCampusIcon(tenant?.branding?.name || 'Campus Gateway'),
      zIndexOffset: 50
    })
      .bindPopup(
        `<div style="font-family:'Inter',sans-serif;font-size:12px;font-weight:700;color:#0f172a;">${escapeHtml(
          tenant?.branding?.name || 'Campus Gateway'
        )}</div>`
      )
      .addTo(map);

    mapRef.current = map;
    initialFocusAppliedRef.current = null;

    const invalidate = () => {
      if (mapRef.current) {
        mapRef.current.invalidateSize({ animate: false });
      }
    };

    const rafId = requestAnimationFrame(invalidate);
    const settleTimer = setTimeout(invalidate, 320);
    const resizeObserver = new ResizeObserver(() => invalidate());
    resizeObserver.observe(container);

    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(settleTimer);
      resizeObserver.disconnect();
      Object.values(markersRef.current).forEach((entry) => {
        try { entry.marker.remove(); } catch { /* ignore */ }
      });
      markersRef.current = {};
      if (campusMarkerRef.current) {
        try { campusMarkerRef.current.remove(); } catch { /* ignore */ }
        campusMarkerRef.current = null;
      }
      if (sosLeafletMarkerRef.current) {
        try { sosLeafletMarkerRef.current.remove(); } catch { /* ignore */ }
        sosLeafletMarkerRef.current = null;
      }
      if (tileLayerRef.current) {
        try { tileLayerRef.current.remove(); } catch { /* ignore */ }
        tileLayerRef.current = null;
      }
      map.remove();
      mapRef.current = null;
    };
  }, [effectiveProvider]);

  // Dynamically update Leaflet tileUrl without tearing down map instance
  useEffect(() => {
    if (effectiveProvider !== 'leaflet' || !mapRef.current) return;
    if (tileLayerRef.current) {
      tileLayerRef.current.setUrl(tileUrl);
    }
  }, [effectiveProvider, tileUrl]);

  // Dynamically update Leaflet campus gateway marker & default view when tenant config updates
  useEffect(() => {
    if (effectiveProvider !== 'leaflet' || !mapRef.current || !campusMarkerRef.current) return;
    campusMarkerRef.current.setLatLng([defaultCenter.lat, defaultCenter.lng]);
    campusMarkerRef.current.setIcon(buildCampusIcon(tenant?.branding?.name || 'Campus Gateway'));
    if (!activeSelectedBus) {
      mapRef.current.setView([defaultCenter.lat, defaultCenter.lng], defaultZoom, { animate: true });
    }
  }, [effectiveProvider, defaultCenter, defaultZoom, tenant, activeSelectedBus]);

  // Smoothly update Leaflet bus markers in place
  useEffect(() => {
    if (effectiveProvider !== 'leaflet') return;
    const map = mapRef.current;
    if (!map) return;

    const seenIds = new Set();

    buses.forEach((bus) => {
      if (!hasValidCoords(bus)) return;
      const lat = Number(bus.location.lat);
      const lng = Number(bus.location.lng);
      seenIds.add(bus.id);

      const isSelected = bus.id === activeSelectedBusId;
      const health = bus.trackingHealth || getBusTrackingHealth(bus, 110);
      const iconSignature = `${bus.number || ''}|${health.status}|${isSelected ? '1' : '0'}`;
      const popupHtml = createPopupHTML(bus, health, lat, lng);

      const existing = markersRef.current[bus.id];
      if (existing) {
        existing.marker.setLatLng([lat, lng]);
        existing.marker.setZIndexOffset(isSelected ? 1000 : 100);
        if (existing.iconSignature !== iconSignature) {
          existing.marker.setIcon(buildBusIcon(bus.number, health.status, isSelected));
          existing.iconSignature = iconSignature;
        }
        if (existing.marker.getPopup()) {
          existing.marker.setPopupContent(popupHtml);
        }
      } else {
        const marker = L.marker([lat, lng], {
          icon: buildBusIcon(bus.number, health.status, isSelected),
          zIndexOffset: isSelected ? 1000 : 100
        }).addTo(map);

        marker.bindPopup(popupHtml, { maxWidth: 250, closeButton: true });
        marker.on('click', () => {
          if (onSelectBusRef.current) {
            onSelectBusRef.current(bus.id);
          }
        });

        markersRef.current[bus.id] = { marker, iconSignature };
      }
    });

    Object.keys(markersRef.current).forEach((id) => {
      if (!seenIds.has(id)) {
        try { markersRef.current[id].marker.remove(); } catch { /* ignore */ }
        delete markersRef.current[id];
      }
    });
  }, [effectiveProvider, buses, activeSelectedBusId]);

  // Pan/Focus selected bus smoothly on Leaflet
  useEffect(() => {
    if (effectiveProvider !== 'leaflet') return;
    const map = mapRef.current;
    if (!map) return;

    if (!activeSelectedBus) {
      map.closePopup();
      return;
    }

    if (hasValidCoords(activeSelectedBus)) {
      const lat = Number(activeSelectedBus.location.lat);
      const lng = Number(activeSelectedBus.location.lng);
      const isFirstFocusForBus = initialFocusAppliedRef.current !== activeSelectedBus.id;
      if (isFirstFocusForBus && (singleBusMode || map.getZoom() < 15)) {
        map.setView([lat, lng], 15, { animate: true });
      } else {
        map.panTo([lat, lng], { animate: true });
      }
      initialFocusAppliedRef.current = activeSelectedBus.id;
    } else {
      map.closePopup();
      if (initialFocusAppliedRef.current !== `offline:${activeSelectedBus.id}`) {
        map.setView([defaultCenter.lat, defaultCenter.lng], defaultZoom, { animate: true });
        initialFocusAppliedRef.current = `offline:${activeSelectedBus.id}`;
      }
    }
  }, [effectiveProvider, activeSelectedBus, singleBusMode, defaultCenter, defaultZoom]);

  // Render & focus SOS emergency pin on Leaflet
  useEffect(() => {
    if (effectiveProvider !== 'leaflet') return;
    const map = mapRef.current;
    if (!map) return;

    if (!validSosCoords) {
      if (sosLeafletMarkerRef.current) {
        try { sosLeafletMarkerRef.current.remove(); } catch { /* ignore */ }
        sosLeafletMarkerRef.current = null;
      }
      return;
    }

    const popupHtml = createSosPopupHTML(sosMarker);
    if (sosLeafletMarkerRef.current) {
      sosLeafletMarkerRef.current.setLatLng([validSosCoords.lat, validSosCoords.lng]);
      sosLeafletMarkerRef.current.setPopupContent(popupHtml);
    } else {
      sosLeafletMarkerRef.current = L.marker([validSosCoords.lat, validSosCoords.lng], {
        icon: buildLeafletSosIcon(),
        zIndexOffset: 2000
      })
        .bindPopup(popupHtml, { maxWidth: 250, closeButton: true })
        .addTo(map);
    }
    map.setView([validSosCoords.lat, validSosCoords.lng], 16, { animate: true });
    sosLeafletMarkerRef.current.openPopup();
  }, [effectiveProvider, validSosCoords, sosMarker]);

  // ========================================================================
  // PROVIDER B: GOOGLE MAPS (DEFAULT WITH AUTOMATIC LEAFLET FALLBACK)
  // ========================================================================
  useEffect(() => {
    if (mapProvider !== 'google') {
      setGoogleReady(false);
      setGoogleError(null);
      return;
    }
    let mounted = true;
    const prevAuthFailure = typeof window !== 'undefined' ? window.gm_authFailure : undefined;
    if (typeof window !== 'undefined') {
      window.gm_authFailure = () => {
        if (mounted) {
          setGoogleError('Google Maps API key rejected or billing disabled — switched to OpenStreetMap');
        }
        if (typeof prevAuthFailure === 'function') {
          try { prevAuthFailure(); } catch { /* ignore */ }
        }
      };
    }

    import('../services/googleMaps')
      .then(({ loadGoogleMaps }) => loadGoogleMaps())
      .then(() => {
        if (mounted) {
          setGoogleError(null);
          setGoogleReady(true);
        }
      })
      .catch((err) => {
        if (mounted) {
          setGoogleError(err?.message || 'Failed to load Google Maps');
        }
      });

    return () => {
      mounted = false;
      if (typeof window !== 'undefined') {
        window.gm_authFailure = prevAuthFailure;
      }
    };
  }, [mapProvider]);

  useEffect(() => {
    if (effectiveProvider !== 'google' || !googleReady || !containerRef.current || !window.google?.maps) return;
    if (gMapRef.current) return;

    const container = containerRef.current;
    const gMap = new window.google.maps.Map(container, {
      center: { lat: defaultCenter.lat, lng: defaultCenter.lng },
      zoom: defaultZoom,
      mapTypeId: 'roadmap',
      streetViewControl: false,
      fullscreenControl: false,
      mapTypeControl: false
    });
    gMapRef.current = gMap;
    gInitialFocusAppliedRef.current = null;
    gOpenInfoBusIdRef.current = null;

    const infoWindow = new window.google.maps.InfoWindow();
    infoWindow.addListener('closeclick', () => {
      gOpenInfoBusIdRef.current = null;
    });
    gInfoWindowRef.current = infoWindow;

    gMap.addListener('click', () => {
      gOpenInfoBusIdRef.current = null;
      infoWindow.close();
    });

    gCampusMarkerRef.current = new window.google.maps.Marker({
      position: { lat: defaultCenter.lat, lng: defaultCenter.lng },
      map: gMap,
      title: tenant?.branding?.name || 'Campus Gateway',
      icon: buildGoogleCampusIcon(),
      zIndex: 50
    });

    const resizeObserver = new ResizeObserver(() => {
      if (gMapRef.current && window.google?.maps) {
        window.google.maps.event.trigger(gMapRef.current, 'resize');
      }
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      Object.values(gMarkersRef.current).forEach((entry) => {
        try { entry.marker.setMap(null); } catch { /* ignore */ }
      });
      gMarkersRef.current = {};
      if (gCampusMarkerRef.current) {
        try { gCampusMarkerRef.current.setMap(null); } catch { /* ignore */ }
        gCampusMarkerRef.current = null;
      }
      if (gSosMarkerRef.current) {
        try { gSosMarkerRef.current.setMap(null); } catch { /* ignore */ }
        gSosMarkerRef.current = null;
      }
      if (gInfoWindowRef.current) {
        try { gInfoWindowRef.current.close(); } catch { /* ignore */ }
        gInfoWindowRef.current = null;
      }
      gInitialFocusAppliedRef.current = null;
      gOpenInfoBusIdRef.current = null;
      gMapRef.current = null;
      container.innerHTML = '';
    };
  }, [effectiveProvider, googleReady]);

  // Sync Google Maps campus marker & default center cleanly without tearing down map instance
  useEffect(() => {
    if (effectiveProvider !== 'google' || !gMapRef.current || !gCampusMarkerRef.current) return;
    gCampusMarkerRef.current.setPosition({ lat: defaultCenter.lat, lng: defaultCenter.lng });
    gCampusMarkerRef.current.setTitle(tenant?.branding?.name || 'Campus Gateway');
    if (!activeSelectedBus && !gInitialFocusAppliedRef.current) {
      gMapRef.current.panTo({ lat: defaultCenter.lat, lng: defaultCenter.lng });
      gMapRef.current.setZoom(defaultZoom);
    }
  }, [effectiveProvider, googleReady, defaultCenter, defaultZoom, tenant, activeSelectedBus]);

  useEffect(() => {
    if (effectiveProvider !== 'google' || !gMapRef.current || !window.google?.maps) return;
    const gMap = gMapRef.current;
    const currentIds = new Set();

    buses.forEach((bus) => {
      if (!hasValidCoords(bus)) return;
      const lat = Number(bus.location.lat);
      const lng = Number(bus.location.lng);
      currentIds.add(bus.id);
      const isSelected = bus.id === activeSelectedBusId;
      const health = bus.trackingHealth || getBusTrackingHealth(bus, 110);
      const iconSignature = `${bus.number || ''}|${health.status}|${isSelected ? '1' : '0'}`;

      const existing = gMarkersRef.current[bus.id];
      if (existing) {
        existing.marker.setPosition({ lat, lng });
        existing.marker.setZIndex(isSelected ? 9999 : 100);
        if (existing.iconSignature !== iconSignature) {
          existing.marker.setIcon(buildGoogleBusIcon(bus.number, health.status, isSelected));
          existing.iconSignature = iconSignature;
        }
        if (gOpenInfoBusIdRef.current === bus.id && gInfoWindowRef.current) {
          gInfoWindowRef.current.setContent(createPopupHTML(bus, health, lat, lng));
        }
      } else {
        const marker = new window.google.maps.Marker({
          position: { lat, lng },
          map: gMap,
          title: `Bus #${bus.number || '—'}`,
          icon: buildGoogleBusIcon(bus.number, health.status, isSelected),
          zIndex: isSelected ? 9999 : 100
        });
        marker.addListener('click', () => {
          if (onSelectBusRef.current) onSelectBusRef.current(bus.id);
          gOpenInfoBusIdRef.current = bus.id;
          if (gInfoWindowRef.current) {
            gInfoWindowRef.current.setContent(createPopupHTML(bus, health, lat, lng));
            gInfoWindowRef.current.open(gMap, marker);
          }
        });
        gMarkersRef.current[bus.id] = { marker, iconSignature };
      }
    });

    Object.keys(gMarkersRef.current).forEach((id) => {
      if (!currentIds.has(id)) {
        try { gMarkersRef.current[id].marker.setMap(null); } catch { /* ignore */ }
        delete gMarkersRef.current[id];
        if (gOpenInfoBusIdRef.current === id) {
          gOpenInfoBusIdRef.current = null;
          gInfoWindowRef.current?.close();
        }
      }
    });
  }, [effectiveProvider, googleReady, buses, activeSelectedBusId]);

  // Pan/Focus selected bus smoothly on Google Maps
  useEffect(() => {
    if (effectiveProvider !== 'google' || !gMapRef.current) return;
    const gMap = gMapRef.current;

    if (!activeSelectedBus) {
      gOpenInfoBusIdRef.current = null;
      gInfoWindowRef.current?.close();
      return;
    }

    if (hasValidCoords(activeSelectedBus)) {
      const lat = Number(activeSelectedBus.location.lat);
      const lng = Number(activeSelectedBus.location.lng);
      const isFirstFocusForBus = gInitialFocusAppliedRef.current !== activeSelectedBus.id;
      gMap.panTo({ lat, lng });
      if (isFirstFocusForBus && (singleBusMode || (gMap.getZoom() || defaultZoom) < 15)) {
        gMap.setZoom(15);
      }
      gInitialFocusAppliedRef.current = activeSelectedBus.id;
    } else {
      gOpenInfoBusIdRef.current = null;
      gInfoWindowRef.current?.close();
      if (gInitialFocusAppliedRef.current !== `offline:${activeSelectedBus.id}`) {
        gMap.panTo({ lat: defaultCenter.lat, lng: defaultCenter.lng });
        gMap.setZoom(defaultZoom);
        gInitialFocusAppliedRef.current = `offline:${activeSelectedBus.id}`;
      }
    }
  }, [effectiveProvider, googleReady, activeSelectedBus, singleBusMode, defaultCenter, defaultZoom]);

  // Render & focus SOS emergency pin on Google Maps
  useEffect(() => {
    if (effectiveProvider !== 'google' || !gMapRef.current || !window.google?.maps) return;
    const gMap = gMapRef.current;

    if (!validSosCoords) {
      if (gSosMarkerRef.current) {
        try { gSosMarkerRef.current.setMap(null); } catch { /* ignore */ }
        gSosMarkerRef.current = null;
      }
      return;
    }

    const pos = { lat: validSosCoords.lat, lng: validSosCoords.lng };
    if (gSosMarkerRef.current) {
      gSosMarkerRef.current.setPosition(pos);
    } else {
      gSosMarkerRef.current = new window.google.maps.Marker({
        position: pos,
        map: gMap,
        title: `SOS: ${sosMarker?.userName || 'Emergency'}`,
        icon: buildGoogleSosIcon(),
        zIndex: 10000
      });
      gSosMarkerRef.current.addListener('click', () => {
        if (gInfoWindowRef.current) {
          gInfoWindowRef.current.setContent(createSosPopupHTML(sosMarker));
          gInfoWindowRef.current.open(gMap, gSosMarkerRef.current);
        }
      });
    }
    if (gInfoWindowRef.current) {
      gInfoWindowRef.current.setContent(createSosPopupHTML(sosMarker));
      gInfoWindowRef.current.open(gMap, gSosMarkerRef.current);
    }
    gMap.panTo(pos);
    gMap.setZoom(16);
  }, [effectiveProvider, googleReady, validSosCoords, sosMarker]);

  // Shared UI Actions
  const handleZoomIn = () => {
    if (effectiveProvider === 'google' && gMapRef.current) {
      gMapRef.current.setZoom((gMapRef.current.getZoom() || defaultZoom) + 1);
    } else {
      mapRef.current?.zoomIn();
    }
  };

  const handleZoomOut = () => {
    if (effectiveProvider === 'google' && gMapRef.current) {
      gMapRef.current.setZoom(Math.max(1, (gMapRef.current.getZoom() || defaultZoom) - 1));
    } else {
      mapRef.current?.zoomOut();
    }
  };

  const fitAllBuses = () => {
    if (effectiveProvider === 'google' && gMapRef.current && window.google?.maps) {
      const bounds = new window.google.maps.LatLngBounds();
      bounds.extend({ lat: defaultCenter.lat, lng: defaultCenter.lng });
      let hasPoints = false;
      buses.forEach((b) => {
        if (hasValidCoords(b)) {
          bounds.extend({ lat: Number(b.location.lat), lng: Number(b.location.lng) });
          hasPoints = true;
        }
      });
      if (hasPoints) gMapRef.current.fitBounds(bounds);
      else gMapRef.current.setCenter({ lat: defaultCenter.lat, lng: defaultCenter.lng });
      return;
    }

    const map = mapRef.current;
    if (!map) return;
    const points = [[defaultCenter.lat, defaultCenter.lng]];
    buses.forEach((b) => {
      if (hasValidCoords(b)) {
        points.push([Number(b.location.lat), Number(b.location.lng)]);
      }
    });
    if (points.length > 1) {
      map.fitBounds(L.latLngBounds(points), { padding: [48, 48], maxZoom: 15 });
    } else {
      map.setView([defaultCenter.lat, defaultCenter.lng], defaultZoom, { animate: true });
    }
  };

  const centerOnCampus = () => {
    if (effectiveProvider === 'google' && gMapRef.current) {
      gMapRef.current.panTo({ lat: defaultCenter.lat, lng: defaultCenter.lng });
      gMapRef.current.setZoom(defaultZoom);
    } else if (mapRef.current) {
      mapRef.current.setView([defaultCenter.lat, defaultCenter.lng], defaultZoom, { animate: true });
    }
  };

  const liveBuses = buses.filter((b) => getBusTrackingHealth(b, 110).isLive);
  const staleBuses = buses.filter((b) => getBusTrackingHealth(b, 110).status === 'STALE');
  const offlineCount = Math.max(0, buses.length - liveBuses.length);

  const focusedBus = activeSelectedBus || (buses.length === 1 ? buses[0] : null);
  const focusedHealth = focusedBus ? (focusedBus.trackingHealth || getBusTrackingHealth(focusedBus, 110)) : null;
  const focusedMissingCoords = Boolean(focusedBus && !hasValidCoords(focusedBus));

  return (
    <div className={`relative w-full h-full min-h-[280px] sm:min-h-[380px] bg-slate-100 rounded-xl overflow-hidden border border-slate-200 select-none ${className}`}>
      {/* Map Canvas */}
      <div ref={containerRef} className="absolute inset-0 z-0 h-full w-full" />

      {/* Floating Status Badges Top-Left */}
      <div className="absolute top-3 left-3 z-[900] flex flex-wrap items-center gap-1.5 max-w-[82%] pointer-events-none">
        <div className="bg-white/95 backdrop-blur-xs border border-slate-200 rounded-lg px-3 py-1.5 text-xs shadow-xs flex items-center gap-2 pointer-events-auto">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="font-bold text-slate-900">{liveBuses.length} Live</span>
          </div>
          <span className="text-slate-300">|</span>
          <span className="text-slate-600 font-medium">{buses.length} Fleet</span>
          <span className="text-slate-300 hidden sm:inline">|</span>
          <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded">
            {effectiveProvider === 'google' ? 'Google Maps' : 'OpenStreetMap'}
          </span>
        </div>

        {mapProvider === 'google' && googleError && (
          <div
            className="bg-amber-50/95 border border-amber-200 text-amber-800 rounded-lg px-2.5 py-1 text-[11px] font-medium flex items-center gap-1 backdrop-blur-xs pointer-events-auto"
            title={googleError}
          >
            <AlertTriangle className="w-3 h-3 text-amber-600" />
            <span>OSM Fallback</span>
          </div>
        )}

        {staleBuses.length > 0 && (
          <div className="bg-amber-50/95 border border-amber-200 text-amber-800 rounded-lg px-2.5 py-1 text-[11px] font-medium flex items-center gap-1 backdrop-blur-xs pointer-events-auto">
            <Clock className="w-3 h-3 text-amber-600" />
            <span>{staleBuses.length} Stale</span>
          </div>
        )}

        {validSosCoords && (
          <div className="bg-rose-600 text-white rounded-lg px-2.5 py-1 text-[11px] font-bold flex items-center gap-1.5 shadow-sm pointer-events-auto">
            <span className="w-2 h-2 rounded-full bg-white animate-ping" />
            <span>SOS Pin Active</span>
          </div>
        )}

        {offlineCount > 0 && (
          <div className="bg-rose-50/95 border border-rose-200 text-rose-700 rounded-lg px-2.5 py-1 text-[11px] font-medium flex items-center gap-1 backdrop-blur-xs pointer-events-auto">
            <AlertTriangle className="w-3 h-3 text-rose-500" />
            <span>{offlineCount} Offline</span>
          </div>
        )}
      </div>

      {/* Floating Map Controls Top-Right */}
      <div className="absolute top-3 right-3 z-[900] flex flex-col gap-1.5">
        <button
          type="button"
          onClick={handleZoomIn}
          className="p-2 bg-white/95 hover:bg-white border border-slate-200 rounded-lg shadow-xs text-slate-700 hover:text-blue-700 transition-all cursor-pointer"
          title="Zoom In"
        >
          <Plus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={handleZoomOut}
          className="p-2 bg-white/95 hover:bg-white border border-slate-200 rounded-lg shadow-xs text-slate-700 hover:text-blue-700 transition-all cursor-pointer"
          title="Zoom Out"
        >
          <Minus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={fitAllBuses}
          className="p-2 bg-white/95 hover:bg-white border border-slate-200 rounded-lg shadow-xs text-slate-700 hover:text-blue-700 transition-all cursor-pointer"
          title="Fit All Fleet Vehicles"
        >
          <Maximize2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={centerOnCampus}
          className="p-2 bg-white/95 hover:bg-white border border-slate-200 rounded-lg shadow-xs text-slate-700 hover:text-blue-700 transition-all cursor-pointer"
          title="Center on Campus Gateway"
        >
          <Navigation className="w-4 h-4" />
        </button>
      </div>

      {/* Legend Bottom-Left: clear of bottom-right attribution */}
      <div className="absolute bottom-3 left-3 z-[900] hidden sm:flex items-center gap-3 bg-white/95 backdrop-blur-xs border border-slate-200 rounded-lg px-3 py-1.5 text-[11px] text-slate-600 shadow-xs pointer-events-none">
        <span className="flex items-center gap-1.5 font-medium">
          <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" /> Live (&lt;60s)
        </span>
        <span className="flex items-center gap-1.5 font-medium">
          <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" /> Stale
        </span>
        <span className="flex items-center gap-1.5 font-medium">
          <span className="w-2 h-2 rounded-full bg-rose-500 inline-block" /> GPS Offline
        </span>
      </div>

      {/* Offline / Awaiting GPS Signal State Overlay */}
      {focusedBus && focusedMissingCoords && !validSosCoords && (
        <div className="absolute left-1/2 -translate-x-1/2 bottom-10 z-[910] max-w-md w-[90%] bg-white/95 backdrop-blur-md text-slate-800 p-3 rounded-xl border border-rose-200 flex items-center justify-between gap-3 shadow-lg">
          <div className="min-w-0">
            <span className="text-[10px] uppercase font-bold tracking-wider text-rose-600 block">
              GPS Offline / Awaiting Signal
            </span>
            <p className="text-xs sm:text-sm font-medium text-slate-700 mt-0.5 truncate">
              <span className="font-mono font-bold text-slate-900">Bus #{focusedBus.number}</span> ({focusedBus.route || 'Campus Route'}) · {focusedHealth?.lastSeenText || 'No GPS fix'}
            </p>
          </div>
          <span className="px-2.5 py-1 bg-rose-50 border border-rose-200 text-rose-700 font-semibold text-xs rounded-lg shrink-0 font-mono">
            OFFLINE
          </span>
        </div>
      )}
    </div>
  );
}

export default TransitMap;
