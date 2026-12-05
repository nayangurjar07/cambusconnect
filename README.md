# CambusConnect Enterprise — Multi-Tenant Campus Transit SaaS

Production-grade multi-tenant SaaS operating platform for campus bus fleets, cryptographic anti-fraud student passes, real-time RTDB GPS telemetry, zero-polling SOS emergency alerting, and unified operations across **Student**, **Driver / Conductor**, **Campus Admin**, and **Platform Owner** portals.

---

## Architecture & Engineering Highlights

- **Frontend & Route Code-Splitting:** Built with **React 19**, **Vite 8**, and **Tailwind CSS v4** following the **Enterprise Transit Blue** design system (`#1E40AF` / `#2563EB` on `#F8FAFC` canvas, `#0F172A` headings, `Inter` UI font, `JetBrains Mono` for bus numbers, RTO numbers, timestamps, and coordinates).
  - Production builds enforce `sourcemap: false` and strip `console`/`debugger` calls (`vite.config.mjs`).
  - **Code-Splitting (`React.lazy`):** Owner, Admin, Driver portals, and `AdminSosBanner` (`9.15 kB`) load lazily via `<Suspense>`, cutting the Student/Auth entry bundle by **67%** (`547.17 kB` → **`181.56 kB`** / **`46.81 kB` gzip**) and isolating Owner UI bundles from student Chrome DevTools downloads.
- **Zero-SDK Auth Claims & Hardened Multi-Tenancy:**
  - Zero hardcoded college slugs (`'iist'` absent everywhere in `src/` and `api/`). Active tenant resolves cleanly: custom domain / subdomain (`<slug>.cambusconnect.in`, 5-min cached dynamic CORS allowlist in `api/_security.js`) → verified `tenantId` Custom Claim → `DEFAULT_TENANT_ID` / `VITE_DEFAULT_TENANT_ID`.
  - Self-contained [`api/sync-claims.js`](file:///c:/Users/07nay/Desktop/crazy/cambus%20saas%20web%20dev%20webiste/api/sync-claims.js) uses zero external npm dependencies (pure Node `crypto` OAuth2 JWT + Identity Toolkit REST) to sync signed Firebase Auth Custom Claims (`role`, `tenantId`, `assignedBusId`, `revoked`) automatically upon login/profile drift in [`AuthContext.jsx`](file:///c:/Users/07nay/Desktop/crazy/cambus%20saas%20web%20dev%20webiste/src/contexts/AuthContext.jsx), eliminating manual CLI setups while pairing cleanly with `functions/index.js` and `scripts/backfill-claims.js`.
  - Separate Owner Control-Plane Firebase (`cambus-owner-114af`) stores `tenants/{slug}` configs and triggers dynamic `switchTenant()` switching (`src/config/firebase.js`), governed by [`owner-firestore.rules`](file:///c:/Users/07nay/Desktop/crazy/cambus%20saas%20web%20dev%20webiste/owner-firestore.rules). `/login` and `/student/*` remain locked to fixed Enterprise Transit Blue.
- **Direct RTDB Tracking & On-Demand Multi-Provider Maps:**
  - **Emerald Heights-Style Admin Fleet Console (`/admin/track` & `/admin/dashboard`):** Live KPI strip (`Total Buses`, `Moving`, `Stopped / Offline`, `Last Updated`), search, status filters, `List`/`Grid` toggle, Haversine `getNearestRouteStop()`, and on-demand `Map` / `Full Fleet Map` modals (`0` map tiles mounted until clicked).
  - **Student Live Track (`/student/track`):** Immediate live map view paired with a real-time telemetry bar (`Status`, `Bus No`, `RTO No`, `Speed`, `Last Updated`, `Nearest Stop`).
  - **Multi-Provider Maps (`TransitMap.jsx`):** Supports `$0` **OpenStreetMap Leaflet** fallback/toggle alongside optional lazy-loaded **Google Maps** (`googleMaps-*.js`, `2.41 kB`, fetched from authenticated `/api/maps-config`) configurable per college in `/admin/settings`.
- **Zero-Polling SOS Emergency System (`src/services/sos.js`):**
  - 2-second press-and-hold + 1-tap confirmation modal ([`SosEmergencyButton.jsx`](file:///c:/Users/07nay/Desktop/crazy/cambus%20saas%20web%20dev%20webiste/src/components/domain/SosEmergencyButton.jsx)) mounted on `/student/home`, `/student/track`, and `/driver/dashboard`.
  - Atomic server-side 60-second RTDB cooldown (`tenants/$tenantId/sos_cooldowns/$uid`), 3-tier GPS fallback (`device_gps` → live bus RTDB fallback → offline coordinate fallback), permanent Firestore `sos_alerts` audit trail, and always-on background-safe lazy-loaded [`AdminSosBanner.jsx`](file:///c:/Users/07nay/Desktop/crazy/cambus%20saas%20web%20dev%20webiste/src/components/domain/AdminSosBanner.jsx) with Web Audio chime, **View on Map** (`SosPin`), **Acknowledge**, and **Resolve**.
- **Zero-Poll Caching & Scale Economics:**
  - Visibility-aware RTDB `live_locations` WebSockets (`0` `/api/bus-location` HTTP polls on Student Home/Track), instant `10-byte` RTDB `meta/configVersion` `localStorage` invalidation (`0` Firestore reads unchanged), Firestore multi-tab `persistentLocalCache()`, and immutable `/assets/*` headers (`vercel.json` & `server.js`).
  - Scales to **10,000–50,000+ concurrent students and 500+ buses**, reducing estimated monthly infra cost from `~$270/month` to **`$20/month` shared Vercel Pro base + under `$3/month` marginal cost per college (`>95%` gross margin)**.

---

## Repository Structure

```text
├── api/                     # 5 Vercel ESM serverless handlers (_security.js, bus-location.js, maps-config.js, save-settings.js, sync-claims.js)
├── functions/               # Firebase Cloud Functions (QR HMAC generator & Custom Claims sync triggers)
├── public/                  # Static root assets (favicon.svg, robots.txt, sitemap.xml)
├── scripts/                 # Operational & CI harnesses (backfill-claims.js, verify-hardening.mjs [12/12 checks])
├── src/
│   ├── components/          # Shared UI primitives, layout shell (AppShell, Topbar), TransitMap.jsx, SosEmergencyButton.jsx, lazy AdminSosBanner.jsx
│   ├── config/              # Multi-tenant Firebase SDK setup, switchTenant(), Owner Control Plane wiring
│   ├── contexts/            # AuthContext (/api/sync-claims + drift refresh), TenantContext (configVersion cache), ToastContext
│   ├── pages/               # Portal views: student/, driver/, admin/, owner/ (Driver/Admin/Owner lazy-loaded)
│   ├── services/            # Auth, transit/RTDB, sos.js, students, workforce, communications, tenants, lazy googleMaps
│   └── utils/               # TOTP QR crypto, theme.js, configVersionCache.js, versionedCacheCore.mjs, csv.js
├── database.rules.json      # Claim & tenant-scoped RTDB rules (live_locations, meta/configVersion, active_sos, sos_cooldowns)
├── firestore.rules          # Zero-read Custom Claims + tenant-isolated Campus Firestore rules
├── owner-firestore.rules    # Owner Control Plane (cambus-owner-114af) rules locking tenants list/admins & users
├── firestore.indexes.json   # Composite indexes
├── server.js                # Hardened local Node HTTP production server (64KB body cap, rate limit, path guards)
├── vercel.json              # Vercel /api/:match* rewrites & immutable /assets/* Cache-Control headers
└── vite.config.mjs          # Vite 8 build config (sourcemap: false, manualChunks, dev API shims)
```

---

## Environment Variables (`.env`)

Configure `.env` and Vercel Environment Variables (see `.env.example` — never commit secrets):

- **Firebase Campus Client (`VITE_FIREBASE_*`):** `API_KEY`, `AUTH_DOMAIN`, `PROJECT_ID`, `STORAGE_BUCKET`, `MESSAGING_SENDER_ID`, `APP_ID`, `MEASUREMENT_ID`, `DATABASE_URL`
- **Owner Control Plane (`VITE_OWNER_FIREBASE_*` & `OWNER_FIREBASE_PROJECT_ID`):** Separate Owner Firebase config (`cambus-owner-114af`)
- **Zero-SDK Claims Sync (Vercel Backend Only):** `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`
- **Tenant & Support Defaults:** `DEFAULT_TENANT_ID`, `VITE_DEFAULT_TENANT_ID`, `VITE_DEFAULT_TENANT_NAME`, `VITE_DEFAULT_TENANT_SHORT_NAME`, `VITE_DEFAULT_TENANT_DOMAIN`, `VITE_ROOT_DOMAINS`, `ALLOWED_ORIGINS`
- **Maps & Encryption:** `GOOGLE_MAPS_API_KEY`, `VITE_GOOGLE_MAPS_API_KEY`, `VITE_DEFAULT_MAP_PROVIDER` (`leaflet` or `google`), `ENCRYPTION_KEY` (32+ chars AES-256-CBC)

---

## Local Development & Verification

```bash
# 1. Install dependencies
npm install

# 2. Run Vite dev server (with LAN access & local /api dev middleware)
npm run dev

# 3. Build production bundle (verifies 181.56 kB entry chunk & zero static maps leak)
npm run build

# 4. Run automated 12-check security, RTDB, CORS, SOS & sync-claims verification suite
node scripts/verify-hardening.mjs

# 5. Serve built dist/ locally via hardened Node HTTP server
npm start
```

---

## Production Deploy Sequence

1. **Ensure Vercel Environment Variables** are set for `production` & `preview` (including `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `DEFAULT_TENANT_ID`, `OWNER_FIREBASE_PROJECT_ID`).
2. **Build, Verify & Deploy to Vercel** (`api/sync-claims.js` starts syncing Custom Claims automatically on login):
   ```bash
   npm run build
   node scripts/verify-hardening.mjs
   vercel --prod
   ```
3. **Backfill Existing Accounts (if migrating legacy accounts before users re-login):**
   ```bash
   node scripts/backfill-claims.js
   ```
4. **Deploy Hardened Campus Rules & Publish Owner Control-Plane Rules:**
   - Campus Firebase (`cambus-connect-iist`): `firebase deploy --only firestore:rules,firestore:indexes,database`
   - Owner Firebase (`cambus-owner-114af`): publish [`owner-firestore.rules`](file:///c:/Users/07nay/Desktop/crazy/cambus%20saas%20web%20dev%20webiste/owner-firestore.rules) in Firebase Console → Firestore Rules.
