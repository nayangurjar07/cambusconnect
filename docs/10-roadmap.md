# 10 — Product Roadmap
# Cambus Connect Enterprise

**Version:** 2.0 (Production Hardened)

---

## Current Production Status (Completed & Verified)

- ✅ **Modern Web Platform (`src/` + Vite 8 + React 19 + Tailwind CSS v4):** Legacy V1 `portals/` HTML files and unused wrappers removed; `181.56 kB` (`46.81 kB` gzip) code-split entry bundle (`React.lazy()` — `-67%` vs V1).
- ✅ **Dynamic Multi-Tenant Control Plane:** Zero hardcoded institution slugs; subdomain/custom-domain routing, 5-min cached dynamic CORS allowlists, isolated `cambus-owner-114af` Owner Firebase (`owner-firestore.rules`), and dynamic `switchTenant()` switching.
- ✅ **Zero-SDK Auth & Custom Claims:** Self-contained `api/sync-claims.js` (pure Node `crypto` OAuth2 + Identity Toolkit REST), `AuthContext` `getIdToken(true)` drift refresh, Cloud Functions triggers, `scripts/backfill-claims.js`, zero-read `firestore.rules`, strict `database.rules.json`, and local RS256 JWT verification.
- ✅ **Direct RTDB Tracking & Caching:** `live_locations` direct WebSocket streaming (`0` `/api/bus-location` polls on Student Home/Track), `10-byte` RTDB `meta/configVersion` `localStorage` cache invalidation, and Firestore multi-tab `persistentLocalCache()`.
- ✅ **Admin Fleet Console & Multi-Provider Maps:** Emerald Heights-style `List`/`Grid` console with KPI strip, Haversine nearest-stop detection, on-demand Map modals (`0` map loads until clicked), plus immediate Student Track map (`$0` OpenStreetMap Leaflet & lazy-loaded Google Maps).
- ✅ **Zero-Polling Emergency SOS & Onboarding Ops:** 2s hold `SosEmergencyButton` on Student Home/Track & Driver Console, atomic 60s RTDB `sos_cooldowns`, 3-tier GPS fallback, Firestore `sos_alerts`, lazy background-active `AdminSosBanner` (`9.15 kB` + Web Audio chime), dynamic SHA-256 TOTP QR pass, 24h device lock, CSV roster import/export, 4-tab shift logs, and **12-check** verification harness (`scripts/verify-hardening.mjs`).

---

## Near-Term Operational Enhancements

### Phase A: Edge Bot Protection & Telemetry Alerting
- [ ] Enable **Firebase App Check (reCAPTCHA Enterprise)** across Web and mobile clients to block scripted abuse.
- [ ] Expand automated synthetic monitoring across primary & tenant subdomains (`<slug>.cambusconnect.in`).
- [ ] Modularize oversized domain service files (`src/services/transit.js`, `src/services/tenants.js`) and unify remaining Admin tables on existing `src/components/ui/DataTable.jsx`.

### Phase B: Native Mobile & Push Notifications
- [ ] **FCM Push Notifications:** Automated route delay, breakdown, and 7-day pass expiry push notifications.
- [ ] **Play Store Distribution:** Production release of the companion Android APK (`LocationForegroundService` background GPS + native scanner container).

### Phase C: Enterprise Analytics & Integrations
- [ ] Historical ridership trend charts, route utilization heatmaps, and scheduled PDF/Excel transport committee exports.
- [ ] Guardian / Parent Pass Status & Arrival notifications.
- [ ] Institutional Google Workspace / Microsoft Entra ID SAML/SSO bridge and ERP fee-sync webhooks.

---

## Scale & Commercial Targets

| Metric | Pilot Cohort | Growth Stage | Scale Target |
|---|---|---|---|
| **Paying Institutions** | `1–3` campuses | `10–25` campuses | `50+` campuses |
| **Concurrent Students (Blaze RTDB)** | `500–2,000` | `10,000+` | **`10,000–50,000+`** (`500+` buses) |
| **Marginal Infra Cost / Campus** | **`<$3/month`** (+ `$20/mo` shared Vercel Pro) | **`<$3/month`** | **`<$3/month`** (`>95%` gross margin) |
