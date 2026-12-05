# 01 — Product Requirements Document (PRD)
# Cambus Connect Enterprise

**Version:** 2.0 (Production Hardened)  
**Status:** Production Ready — Multi-Tenant SaaS  

---

## 1. Problem Statement

Campus bus transportation at Indian educational institutions traditionally relies on paper passes, spreadsheets, unverified driver dispatch, and informal WhatsApp groups. Administrators lack real-time fleet visibility, drivers lack digital headcount and incident tools, and students cannot track vehicle locations or validate pass expiry reliably.

**Core operational challenges solved:**
- Static/paper bus passes prone to screenshot forwarding and proxy boarding → replaced by cryptographic rotating QR passes + device binding.
- Blind student commutes → replaced by real-time route-scoped live tracking (`RTDB`).
- Spreadsheet headcounts and unlogged boardings → replaced by atomic transactional QR check-in/check-out ledgers.
- Expensive per-college isolated deployments and `$270+/mo` polling/map overhead → replaced by a multi-tenant SaaS backbone at `<$3/mo` marginal infra cost per college.

---

## 2. Target Users

| Role | Description | Scale per Institution |
|---|---|---|
| **Owner** | Platform SaaS operator managing all tenant colleges, plan tiers & brand accents | Platform-wide (`1` team) |
| **Admin** | Campus transport coordinator managing fleet, routes, crew, students, shifts & settings | `1–5` per institution |
| **Driver / Conductor** | Vehicle operators broadcasting live GPS, verifying passes & updating headcount | `5–60` per institution |
| **Student** | Commuters using live route tracking, digital QR pass, notifications & helpdesk | `200–10,000+` per institution |

---

## 3. Product Architecture Goals

1. **Zero-Trust Multi-Tenant Isolation:** Dynamic subdomain/custom-domain routing backed by Firebase Auth Custom Claims (`role`, `tenantId`, `assignedBusId`, `revoked`), strict `firestore.rules`, and `database.rules.json`.
2. **Ultra-Low-Cost Real-Time Telemetry:** Direct visibility-aware Firebase RTDB `live_locations` streams (`0` `/api/bus-location` HTTP polls on Student views), `10-byte` `meta/configVersion` cache invalidation, and on-demand Admin fleet maps (`$0` OpenStreetMap default option or lazy-loaded Google Maps).
3. **Anti-Fraud QR Boarding Verification:** Camera (`BarcodeDetector` / `jsQR` / `Html5Qrcode`) & manual verification terminal with atomic `buses/{busId}` headcounts and anti-passback shift lockouts.
4. **High-Performance Web App:** Fixed Enterprise Transit Blue UX (`#1E40AF` / `#2563EB` on `#F8FAFC`), `React.lazy()` route code-splitting (`181.56 kB` / `46.81 kB` gzip Student entry bundle), and offline multi-tab Firestore `persistentLocalCache()`.
5. **Zero-Polling Emergency SOS:** 2-second press-and-hold + 1-tap confirmation button on Student Home/Track & Driver Console, atomic 60-second RTDB server cooldown (`sos_cooldowns`), 3-tier GPS fallback, Firestore audit log (`sos_alerts`), and always-on lazy-loaded `AdminSosBanner` (`9.15 kB`) with Web Audio chime.

---

## 4. Functional Scope (Implemented in Production)

### Student Portal (`/student/*`)
- **Fixed Transit Blue UI:** Locked permanently to `#1E40AF` / `#2563EB` on `#F8FAFC` (zero dynamic color overrides on `/login` or `/student/*`).
- **Home Dashboard (`/student/home`):** Pass active/expiry status pill, stop & eco-savings summary (`getStudentTripsCount` with zero composite-index dependencies), live transit status card, and route-filtered announcements.
- **Live Bus Track (`/student/track`):** Immediate live map (`TransitMap.jsx`, OpenStreetMap Leaflet `$0` or lazy Google Maps) paired with a real-time telemetry bar (`Status`, `Bus No`, `RTO No`, `Speed`, `Last Updated`, `Nearest Stop`) via direct RTDB subscription (`0` HTTP polls).
- **Digital QR Bus Pass (`/student/bus-pass`):** Cryptographic SHA-256 TOTP QR pass, server clock sync, and 24-hour single-device binding.
- **Self-Service & SOS Modules (`/student/search`, `/student/notifications`, `/student/lost-found`, `/student/support`, `/student/profile`):** Route/stop discovery, route-filtered alerts, Lost & Found tickets, Support helpdesk, read-only Student Profile, and 2s hold **Emergency SOS** trigger.

### Driver & Conductor Portal (`/driver/*`, lazy-loaded)
- **Telemetry Cockpit (`/driver/dashboard`):** Priority crew arbitration (`Primary Driver` > `Secondary Driver` > `Primary Conductor` > `Secondary Conductor`) with WakeLock background GPS & adaptive broadcast throttling directly to RTDB / `/api/bus-location`.
- **Field QR Terminal (`/driver/scan-pass`):** Tri-mode (`Check-In +1`, `Check-Out -1`, `Verify Only`) camera & image QR verification with atomic transactions (`incrementBusHeadcount`), CSV boarding export, and shift anti-passback lock.
- **Operations Tools (`/driver/schedule`, `/driver/alerts`, `/driver/support`):** Ordered stop checklists and 1-tap delay/breakdown/capacity broadcasts.

### Admin Portal (`/admin/*`, lazy-loaded)
- **Command Overview (`/admin/dashboard`) & Fleet Console (`/admin/track`):** Emerald Heights-style console showing KPI cards (`Total Buses`, `Moving`, `Stopped / Offline`, `Last Updated`), search, status filter pills, `List`/`Grid` toggle, Haversine nearest-stop calculation, on-demand `Map` / `Full Fleet Map` modals (`0` map tiles loaded until clicked), and always-on background-active lazy-loaded **Admin SOS Alert Banner** (`Web Audio` chime + one-click **View on Map** / **Acknowledge** / **Resolve**).
- **Fleet, Routes, Staff & Students CRUD:** Uniqueness validation, Primary/Secondary crew slot conflict detection, bulk CSV import (400-doc batches), customizable student CSV schema, bulk password generation (`crypto.getRandomValues()`), 4-tab shift audit logs with CSV export, Notifications broadcaster, and Helpdesk.
- **Campus Settings (`/admin/settings`):** Campus name, short code, map provider (`Leaflet OpenStreetMap` / `Google Maps`), custom tile URL, center coordinates, zoom, GPS cadence, and encrypted hardware GPS gateway (`Traccar`, `MapmyIndia`, `Custom API`). Color picker controls are intentionally excluded from Tenant Admin.

### Owner Control Plane (`/owner/*`, lazy-loaded & isolated)
- **Separate Auth & Chunk Isolation:** Dedicated Owner Firebase control plane (`OwnerLogin`, `OwnerDashboard`, `OwnerTenants`, `OwnerSettings`) shipped strictly in lazy bundles never downloaded by Students.
- **Zero-Touch Tenant Provisioning:** Separate Owner Firebase (`cambus-owner-114af`, hardened via `owner-firestore.rules`) provisions `<slug>.cambusconnect.in` (or custom domain) tenant partitions, triggers dynamic `switchTenant()` project switching, manages `brandColor` (`primaryColor`) accent strictly in Owner Portal, suspends/activates campuses, and configures tenant admin directories cleanly.

---

## 5. Non-Functional & Verification Specifications

| Requirement | Production Specification |
|---|---|
| **Entry Bundle Size** | `181.56 kB` (`46.81 kB` gzip) via `React.lazy` splitting (**67% reduction**); `sourcemap: false`; stripped console/debugger |
| **Real-Time Scale** | `10,000–50,000+` concurrent students & `500+` buses on Firebase Blaze RTDB |
| **Telemetry Cost** | **`$20/mo` shared Vercel Pro base + `<$3/mo` per 1,000-student college** (`>95%` SaaS gross margin) |
| **Security Verification** | Continuous `12`-check harness (`node scripts/verify-hardening.mjs`) validating rules, CORS, claims, SOS, `sync-claims` & chunks |
