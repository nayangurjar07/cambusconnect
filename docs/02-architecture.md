# Cambus Connect — System Architecture (`02-architecture.md`)

## 1. High-Level Overview
Cambus Connect Enterprise is a multi-tenant campus transit SaaS platform built with **React 19**, **Vite 8**, **Tailwind CSS v4**, **Firebase Authentication (Custom Claims)**, **Cloud Firestore (Multi-Tab `persistentLocalCache`)**, **Firebase Realtime Database (RTDB)**, **Firebase Cloud Functions**, and **Vercel ESM Serverless APIs (`/api/*`)**.

The platform isolates four operational portals plus the background SOS banner using `React.lazy()` route code-splitting (`src/App.jsx` & `AppShell.jsx`), cutting the main Student/Auth entry chunk from `547.17 kB` to **`181.56 kB` (`46.81 kB` gzip)** and ensuring students never download Owner or Admin SOS banner bundles:
- **Student Portal (`/student/*`):** Fixed Enterprise Transit Blue (`#1E40AF` / `#2563EB`), immediate live map + telemetry strip (`Track.jsx`), cryptographic TOTP QR bus pass (`BusPass.jsx`), 2s hold **Emergency SOS** trigger (`SosEmergencyButton.jsx`), route lookup, and alerts.
- **Driver & Conductor Portal (`/driver/*`, `/conductor/*` — lazy-loaded):** Hardware GPS telemetry cockpit + SOS button (`Dashboard.jsx`), route stop checklist (`Schedule.jsx`), one-tap incident dispatch (`Alerts.jsx`), and optical QR terminal (`ScanPass.jsx`).
- **Admin Portal (`/admin/*` — lazy-loaded):** Emerald Heights-style fleet console (`Tracking.jsx`, `Dashboard.jsx`) with KPI strip, `List`/`Grid` matrix, nearest-stop telemetry, on-demand map modals (`0` map loads until clicked), always-on background-active lazy `AdminSosBanner.jsx` (`9.15 kB` with Web Audio chime), and crew/student/route/shift CRUD.
- **Owner Portal (`/owner/*` — lazy-loaded & separate Firebase Control Plane `cambus-owner-114af`):** Tenant provisioning, `switchTenant()` isolated Firebase project switching, custom domains, Owner-only tenant brand accents (`Tenants.jsx`), and dedicated [`owner-firestore.rules`](file:///c:/Users/07nay/Desktop/crazy/cambus%20saas%20web%20dev%20webiste/owner-firestore.rules).

---

## 2. Dynamic Multi-Tenant Routing & Zero-Read Cache Architecture

### Tenant Precedence (`src/config/firebase.js` & `api/_security.js`)
Zero hardcoded college slugs exist in code (`'iist'` removed across `api/` and `src/`). Every request resolves the active tenant strictly in this order:
1. **Request Hostname / Subdomain / Custom Domain:** `<slug>.cambusconnect.in` or dynamic active `customDomains` lookup cached `5 min` in serverless memory (`getDynamicTenantDomainsRegistry()`).
2. **Authenticated User's `tenantId` Custom Claim:** Verified inside Firebase JWT (`request.auth.token.tenantId`).
3. **Environment Default:** `DEFAULT_TENANT_ID` / `VITE_DEFAULT_TENANT_ID` (fallback `'default'`).

### `10-Byte` RTDB `configVersion` Cache (`src/contexts/TenantContext.jsx` & `src/utils/configVersionCache.js`)
- Instead of polling Firestore or expiring configs on fixed 24h timers, `TenantContext` caches full tenant branding, fleet settings, and map configuration in `localStorage` (`cambus_tenant_cfg_v3_<slug>`).
- Clients subscribe strictly to the lightweight integer at `meta/configVersion` (or `tenants/{slug}/meta/configVersion`) in RTDB (`~10 bytes`).
- **0 Firestore reads** occur across unchanged page loads; saving settings in `/admin/settings` increments `configVersion` in RTDB (`bumpTenantConfigVersion()`), invalidating connected browsers instantly.

---

## 3. Direct RTDB Telemetry & Multi-Provider On-Demand Mapping

### Real-Time Telemetry Pipeline (`0` Student HTTP Polls)
- **Write Path (Driver/Conductor & Hardware):** Driver/Conductor devices stream coordinates directly via RTDB / `POST /api/bus-location` with crew priority (`Primary Driver > Secondary Driver > Primary Conductor > Secondary Conductor`), enforcing claim verification and anti-spoof checks (`activeBroadcaster.email === auth.token.email`).
- **Read Path (Student & Admin):**
  - Student Home (`Dashboard.jsx`) and Student Track (`Track.jsx`) consume direct Firebase RTDB subscriptions (`subscribeToLiveBusRTDB()` on `live_locations/{busId}` / `tenants/{slug}/live_locations/{busId}`) with automatic `document.visibilityState` detach — **`0` `/api/bus-location` HTTP polls**.
  - Admin Dashboard & Fleet Console consume `subscribeToAllLiveBusesRTDB()` + Haversine nearest-stop calculation (`getNearestRouteStop()`).
- **Scale & Unit Economics:** Scales cleanly to **10,000–50,000+ concurrent students and 500+ buses** on Firebase Blaze RTDB, lowering infra cost from `~$270/month` (15s polling + always-on maps) to **`$20/month` Vercel Pro shared base + `<$3/month` marginal cost per 1,000-student college** (`>95%` SaaS gross margin).

### Multi-Provider Mapping (`src/components/TransitMap.jsx`)
- **OpenStreetMap Leaflet (`$0` raster tiles) + Lazy Google Maps:** Supports both `$0` OpenStreetMap (`https://tile.openstreetmap.org/{z}/{x}/{y}.png`) / CARTO Leaflet tiles and **Google Maps** (code-split into lazy `googleMaps-*.js` `2.41 kB` chunk loaded via JWT-verified `/api/maps-config`) configurable per tenant in `/admin/settings` (`resolveMapProvider()`), with automatic OpenStreetMap fallback if Google Maps authorization fails.
- **Zero-Waste Admin Modals:** Admin `/admin/track` and `/admin/dashboard` render `0` `<TransitMap />` instances on load; maps mount strictly inside on-demand modals when clicking **Map** or **Full Fleet Map**.

---

## 4. Security, Zero-SDK Claims & Emergency SOS Enforcement
- **Zero-SDK Login Sync & Cloud Function Claims (`api/sync-claims.js` + `functions/index.js` + `scripts/backfill-claims.js`):** Pure Node `crypto` RS256 OAuth2 + Identity Toolkit REST API sets `{ role, tenantId, assignedBusId, revoked }` automatically when `AuthContext.jsx` detects missing or drifted claims (`getIdToken(true)`), complementing Cloud Function write triggers cleanly.
- **Zero-Read Security Rules (`firestore.rules`, `database.rules.json` & `owner-firestore.rules`):** `isAuthorizedUser()`, `isAdmin()`, and `isDriver()` inspect `request.auth.token.*` directly without per-request `get()` calls (`!userExists()` bypass eliminated). RTDB rules restrict crew writes to same-tenant staff/admins (supporting substitute relief crew across campus buses) and lock Student reads strictly to `assignedBusId`. Separate `owner-firestore.rules` protects `cambus-owner-114af` against public `tenants`/`admins` collection listing.
- **Zero-Polling Emergency SOS Pipeline (`src/services/sos.js`):** 2s press-and-hold trigger enforces an atomic 60-second server-side RTDB cooldown (`tenants/$tenantId/sos_cooldowns/$uid` validated against `now`), falls back across device GPS → bus RTDB GPS → offline payload, logs permanently to Firestore `sos_alerts` (sender-only single-doc `get`; Admin-only `list`/resolve), and pushes instant alerts to `tenants/$tenantId/active_sos` listened continuously even in background Admin tabs.
- **Local RS256 Server Auth (`api/_security.js`):** Serverless endpoints verify Firebase JWT signatures cryptographically against cached Google X.509 public certs (`0` outbound `accounts:lookup` calls on telemetry/maps/claims routes).
- **Build & HTTP Hardening (`vite.config.mjs`, `vercel.json`, `server.js`):** `sourcemap: false`, console/debugger stripping, `64 KB` payload cap (`413`), rate limiting (`429`), immutable `/assets/*` `Cache-Control`, and automated `12`-check verification (`node scripts/verify-hardening.mjs`).
