# Cambus Connect — Institutional Security & Architecture Brief

**Prepared For:** College IT Director / Systems & Security Administrator  
**Architecture Summary:** Multi-Tenant React 19 + Vite 8 (`React.lazy` split bundles) • Zero-Read Custom Claims Firestore Rules • Direct Firebase RTDB Telemetry • Local RS256 Vercel Serverless Verification

---

## 1. Zero-Trust Multi-Tenant Isolation & Firebase Custom Claims

Every institution resolves dynamically from subdomain/custom host (`<college>.cambusconnect.in`), verified Custom Claims, or environment defaults (**zero hardcoded tenant slugs**):
- **Zero-SDK Auth Custom Claims (`api/sync-claims.js` + `functions/index.js` + `scripts/backfill-claims.js`):** Pure Node `crypto` RS256 OAuth2 + Identity Toolkit REST syncs `{ role, tenantId, assignedBusId, revoked }` automatically on login/drift without external SDK dependencies. `AuthContext.jsx` watches live profile snapshots (`getIdToken(true)`) and forces immediate sign-out on revoked/suspended accounts.
- **Zero-Read `firestore.rules` & Control-Plane `owner-firestore.rules`:** Eliminated the `!userExists()` bypass (denying unprofiled tokens) and eliminated the 4x `exists()`/`get()` rule-evaluation read multiplier by verifying `request.auth.token.*` directly. `owner-firestore.rules` isolates `cambus-owner-114af` against public collection `list` queries while preserving single-doc `tenants/{slug}` `get`.
- **Strict RTDB `database.rules.json` & Zero-Polling SOS Security:** Telemetry writes on `live_locations/$busId` permit only verified same-tenant staff/admins (`activeBroadcaster.email === auth.token.email`); Student `.read` locks strictly to `assignedBusId`. Emergency SOS (`active_sos` & `sos_cooldowns`) enforces atomic 60s server cooldown (`now`), `userUid === auth.uid` ownership, and Admin-only list/resolution.

---

## 2. Cryptographic Bus Pass & Anti-Fraud Engineering

1. **Dynamic Rotating SHA-256 TOTP (`src/utils/crypto.js`):** Cryptographic tokens defeat forwarded WhatsApp screenshots; clients synchronize server clock offsets cleanly to avoid mobile skew rejections.
2. **24-Hour Single-Device Lock:** Active sessions bind to one student device (`deviceSwitchLockedUntil`), blocking concurrent account sharing.
3. **Atomic Transactional Headcount & Anti-Passback Lockout:** `incrementBusHeadcount()` executes inside Firestore `runTransaction()` and blocks repeat shift scans (`180 min` Driver / `240 min` Admin default cooldown).

---

## 3. Hardened Serverless APIs, Bundle Isolation & CORS

- **Local RS256 JWT Verification (`api/_security.js`):** Telemetry, maps, settings, and claims routes verify RS256 signatures against cached Google X.509 public certs (`0` external `accounts:lookup` calls per request).
- **Dynamic 5-Min CORS Allowlist (`403` on Spoofs):** Rejects unapproved origins and `.vercel.app` spoof attempts while caching active tenant `customDomains` for 5 minutes in memory.
- **Code-Split Bundle Isolation (`src/App.jsx` & `vite.config.mjs`):** Production builds strip sourcemaps (`sourcemap: false`) and `console`/`debugger`, lazy-load Owner/Admin/Driver portals and `AdminSosBanner` (`9.15 kB`) (`181.56 kB` / `46.81 kB` gzip Student entry JS vs `547.17 kB` previously — `-67%`), and enforce AES-256-CBC server encryption for optional hardware GPS keys.
- **Automated Regression Verification (`scripts/verify-hardening.mjs`):** Enforces **`12/12`** checks covering zero secrets/`'iist'` strings, rules, `configVersion` caching, split chunks, dynamic CORS, live `server.js` HTTP caps, SOS cooldown/rules, and `api/sync-claims.js` spoof immunity.

---

## 4. Direct RTDB Streaming, Instant `configVersion` Caching & Scale Economics

- **Direct RTDB Telemetry (`0` Student Polls):** Student Home and Student Track stream `live_locations` directly over WebSockets with visibility-aware auto-detach (`0` `/api/bus-location` HTTP polls).
- **`10-Byte` RTDB `meta/configVersion` Invalidation:** Cached `localStorage` branding/settings incur **`0` Firestore reads** across visits and refresh instantaneously whenever Admins update settings.
- **Scale & Unit Cost:** Supports **10,000–50,000+ concurrent students and 500+ buses** on Firebase Blaze RTDB, lowering per-campus infra cost from `~$270/month` to **`$20/month` shared Vercel Pro base + `<$3/month` marginal cost per college** (`$0` OpenStreetMap Leaflet support, on-demand Admin fleet map modals, and optional lazy-loaded `googleMaps` `2.41 kB` chunk).
