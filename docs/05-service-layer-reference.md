# Cambus Connect — Service Layer Reference (`05-service-layer-reference.md`)

## 1. Transit & Direct RTDB Telemetry (`src/services/transit.js`)

### Direct RTDB Live Subscriptions (`0` Student HTTP Polls)
- **`subscribeToLiveBusRTDB(busId, onUpdate)`:** Used by Student Live Track (`src/pages/student/Track.jsx`) to subscribe directly to Firebase RTDB `live_locations/{busId}` (or `tenants/{slug}/live_locations/{busId}`) with automatic `document.visibilityState` pause/detach on hidden tabs — eliminating `15s` HTTP `/api/bus-location` polling completely.
- **`subscribeToAllLiveBusesRTDB(onUpdate)`:** Used by Admin Fleet Console (`Tracking.jsx`) and Admin Overview (`Dashboard.jsx`) for instant fleet-wide RTDB synchronization.
- **`updateBusLiveLocation(options)` & `releaseBusLiveStream(busId, userEmail)`:** Driver/Conductor shift GPS stream broadcast enforcing crew hierarchy (`Primary Driver [1] > Secondary Driver [2] > Primary Conductor [3] > Secondary Conductor [4]`) and clean stop state writes (`active: false`, `stoppedAt`).
- **`getFleetMotionState(bus)` & `getNearestRouteStop(bus, routes)`:** Computes `MOVING` (`speed > 2 km/h` and active fix), `STOPPED`, or `OFFLINE`, and derives the nearest route stop using Haversine coordinates (`src/services/transit.js`).
- **`getStudentTripsCount(studentId)`:** Uses a single-field Firestore query (`where('studentId', '==', studentId)`) with a 3-minute per-tenant/month memory cache (`tripsCountCache`), avoiding composite-index `400` errors across multi-tenant Firebase projects.
- **`incrementBusHeadcount()` & `logBoarding()`:** Atomic Firestore transaction on `buses/{busId}` paired with `trips` and `daily_boardings` logs.

---

## 2. Versioned Config Cache (`src/utils/configVersionCache.js` & `src/contexts/TenantContext.jsx`)
- **`subscribeToConfigVersion()` & `syncVersionedLocalCache()`:** Subscribes to the 10-byte RTDB integer at `meta/configVersion` (or `tenants/{slug}/meta/configVersion`), serving tenant branding and fleet settings from `localStorage` (`cambus_tenant_cfg_v3_*`) with **0 Firestore reads** unless an Admin/Owner bumps the version via `bumpTenantConfigVersion()`.
- **`DEFAULT_MAP_PROVIDER` & `resolveMapProvider(raw)`:** Shared resolver selecting Leaflet OpenStreetMap (`$0`) or lazy Google Maps cleanly across `TransitMap.jsx`, `TenantContext.jsx`, `tenants.js`, and `AdminSettings`.

---

## 3. Lazy Map Loader (`src/services/googleMaps.js`)
- Loaded strictly via dynamic `import('../services/googleMaps')` inside `TransitMap.jsx` only when a tenant uses Google Maps (`googleMaps-*.js` split chunk, `2.41 kB`), keeping main entry and tracking bundles clean of static Maps script tags.
- `fetchBackendMapsKey()` checks session cache (`30 min` TTL) and JWT-authenticated `GET /api/maps-config`, falling back automatically to OpenStreetMap Leaflet (`effectiveProvider === 'leaflet'`) on any load/authorization error.

---

## 4. Emergency SOS, Workforce, Student, Communications & Tenant Services
- **Zero-Polling SOS Service (`src/services/sos.js`):**
  - `triggerSosAlert({ user, profile, activeBus })`: Forces `getIdToken(true)` if `tenantId` claim is missing, resolves 3-tier coordinates (`device_gps` → live bus RTDB fallback → alert without fix), creates `sos_alerts/{alertId}` in Firestore, and executes an atomic multi-path `rtdbUpdate()` updating both `tenants/$tenantId/sos_cooldowns/$uid` (`rtdbServerTimestamp()`, 60s server limit) and `tenants/$tenantId/active_sos/$alertId`.
  - `subscribeToActiveSosRTDB(rtdbTenantId, onUpdate)`: Background-active listener (stays attached when Admin tabs are hidden so Web Audio alerts fire immediately), paired with `acknowledgeSosAlert()` and `resolveSosAlert()`.
  - `subscribeToOwnSosAlert(alertId, firestoreTenantId, onUpdate)`: Reflects live Admin Acknowledged/Resolved state back to the sender without exposing other users' alerts.
- **Workforce (`src/services/workforce.js`):** Primary/Secondary Driver & Conductor assignment with conflict checks (`validateStaffRoleConflict()`, `syncStaffToBus()`).
- **Students (`src/services/students.js`):** Multi-strategy student resolution, cryptographic password generator (`crypto.getRandomValues()`), custom CSV schema validation, and 400-doc batched imports.
- **Communications (`src/services/communications.js`):** Real-time route-targeted notifications, support tickets, and Lost & Found CRUD.
- **Tenants (`src/services/tenants.js`):** Owner tenant creation/suspension, custom domain registration, `saveTenantSettings()` (which bumps RTDB `configVersion`), and isolated multi-project Firebase switching (`switchTenant()`).
- **Theme (`src/utils/theme.js`):** Fixed Enterprise Transit Blue Tailwind palette everywhere; `applyBrandThemeColor()` sets only `--brand-primary` / `--brand-on-primary` subtle header accent tokens in Admin/Driver chrome.
