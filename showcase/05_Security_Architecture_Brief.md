# Cambus Connect — Institutional Security & Architecture Brief

**Prepared For:** College IT Director / Systems & Security Administrator  
**Architecture Summary:** Multi-Tenant React SaaS + Express/Serverless Token-Verified APIs + Firebase Tenant Partitioning + Native Android Foreground GPS Container  

---

## 1. Multi-Tenant Data Isolation (`/tenants/{slug}/*`)

Every institution operates inside its own logical subdomain (`<college>.cambusconnect.in` -> active tenant key resolved at runtime):
- **Namespaced Storage:** Institutional students, buses, routes, drivers, shift configs, and `boarding_logs` are partitioned under `/tenants/{tenantId}/*` in Cloud Firestore rather than commingled in shared flat collections.
- **Database Security Rules Enforcement (`firestore.rules` & `database.rules.json`):**
  - Custom rule predicates (`isSuperAdmin()`, `isTenantAdmin(tenantId)`, `belongsToTenant(tenantId)`) enforce strict cross-tenant isolation server-side inside Firebase Rules.
  - Students can read only their own profile/telemetry-authorized bus routes and cannot alter `status`, `passValidity`, or `qrSecret`.
  - Realtime Database live GPS nodes (`live_locations`) block unauthorized public or student writes — only verified drivers assigned to the active bus/tenant or authorized admins can publish telemetry coordinates.

---

## 2. Cryptographic Bus Pass & Anti-Fraud Engineering

Static barcodes and static images can be forged in seconds. Cambus Connect enforces four overlapping protections:
1. **15-Second Rotating SHA-256 TOTP (`src/utils/crypto.js`):**
   - QR tokens compute a SHA-256 cryptographic digest across the student's secret (`qrSecret`) and time window `TIME_STEP_MS = 15 * 1000` (15 seconds).
   - Clients call `/api/maps-config` (`syncServerClockOffset()`) so phone clock skew never causes false rejections, while scanner validation allows a tight ±1 window drift tolerance (~30–45s maximum mathematical lifetime).
2. **24-Hour Single-Device Lock:**
   - Upon sign-in, the active session binds to the student's browser/device fingerprint. Switching devices triggers a `24 * 60 * 60 * 1000` ms (`deviceSwitchLockedUntil`) security cooldown on the student record, defeating shared passwords across roommates.
3. **Shift Anti-Passback Lockout & Atomic Headcounts:**
   - A valid QR scan writes an audit event to `boarding_logs` + bus `boardings` subcollection and executes `incrementBusHeadcount` atomically inside a Firestore transaction.
   - Scanning the same pass twice during the same shift triggers the configurable anti-passback block (defaults: **180 minutes** Driver scanner, **240 minutes** Admin scanner).

---

## 3. Backend API Verification & Credential Protection

- **Bearer ID Token Validation:** Privileged backend routes (including Platform Owner provisioning endpoints such as `/api/owner-provision-admin` and settings updates) require and verify a Firebase Auth ID Token (`Authorization: Bearer <token>`) using Firebase Admin SDK before checking `role` and `tenantId` claims/records.
- **No Client-Side Secret Leakage:** External hardware GPS credentials (e.g., MapmyIndia API credentials configured in `/api/save-settings`) are encrypted at rest on the backend and never shipped back to Student or Driver browsers.
- **Rate Limiting & CORS Hygiene:** Express endpoints apply request rate limits, CORS allowlists scoped to authorized campus domains, strict parameter validation, and zero hardcoded fallback admin/student demo credentials in production bundles.

---

## 4. Telemetry Cost & Bandwidth Optimization (Zero Hardware Mode)

Cambus Connect routes GPS coordinates through a three-layer throttle designed for smooth campus UX and minimal cloud billing:
1. **Driver Priority Hierarchy:** Primary Driver > Secondary Driver > Primary Conductor > Secondary Conductor prevents conflicting dots when multiple staff board the same bus.
2. **RAM Location Cache (`/api/bus-location`):** Serves student viewers from server memory for `<35s` windows without hitting Firestore reads on every map pan.
3. **Adaptive Eco-Mode Writes:** Firebase RTDB syncs at **60s** intervals when students are actively watching (or **300s / 35m displacement** when idle), and Firestore `buses/{busId}` snapshots batch at **25s active / 90s eco / 120m displacement**.

---

## 5. Android APK Hardening (`Kotlin WebView + LocationForegroundService`)

- **Minimal Attack Surface:** Exported components and WebView origins/navigation in `MainActivity.kt` and `AndroidManifest.xml` are strictly constrained.
- **Explicit Foreground Notification:** `LocationForegroundService.kt` runs only during active driver shifts with a visible Android foreground notification while holding a partial WakeLock for reliable lock-screen GPS capture.
