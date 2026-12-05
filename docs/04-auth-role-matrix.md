# 04 — Auth Flow & Role Permission Matrix
# Cambus Connect Enterprise

**Version:** 2.1 (Zero-SDK Claims Sync, SOS Guards & Zero-Trust Rules)

---

## 1. Authentication & Zero-Trust Token Architecture

- **Provider:** Firebase Authentication (Email/Password + Google SSO where enabled).
- **Zero-SDK Login Claims Sync & Cloud Functions (`api/sync-claims.js` + `functions/index.js` + `scripts/backfill-claims.js`):**
  Every user's Firebase ID Token carries signed Custom Claims synced automatically upon login/drift via self-contained `POST /api/sync-claims` (pure Node `crypto` RS256 OAuth2 + Identity Toolkit REST, zero external npm packages) as well as Firestore write triggers:
  ```json
  {
    "role": "student | driver | conductor | admin | owner | revoked",
    "tenantId": "<campus-slug | default>",
    "assignedBusId": "<bus-doc-id | null>",
    "revoked": false
  }
  ```
- **Claim Drift & Revocation Protection (`src/contexts/AuthContext.jsx`):**
  - `isAuthenticated` trusts Firebase Auth state strictly (no `localStorage` bypass).
  - Live profile listener `syncTokenClaimsWithProfile()` compares live Firestore `role`, `assignedBusId`, `tenantId`, and `revoked` state against `user.getIdTokenResult().claims`, invokes `POST /api/sync-claims` if missing/drifted, and forces `user.getIdToken(true)` (max once per 15s per profile signature).
  - Revoked/Terminated/Suspended users are signed out immediately and session storage cleared.

---

## 2. Two-Layer Access Boundary

1. **Client Route Guards (`src/App.jsx` & `AppShell.jsx`):**
   - Admin, Driver, Owner portals, and `AdminSosBanner` (`9.15 kB`) are **lazy-loaded** (`React.lazy()`) and gated behind verified `role` and tenant subdomain matching (`isSubdomainLocked`).
   - Students never download Owner JS chunks or Admin SOS banner code in DevTools.
2. **Database & API Server Enforcement (`firestore.rules`, `database.rules.json`, `owner-firestore.rules`, `api/_security.js`):**
   - **`firestore.rules`:** `!userExists()` bypass removed; unprofiled accounts are denied (`false`). Helper functions (`isAuthorizedUser()`, `isAdmin()`, `isDriver()`, `callerTenant()`, `callerAssignedBusId()`) read `request.auth.token.*` claims directly, eliminating the 4x rule-evaluation `get()` read multiplier. `sos_alerts` restricts `list` & updates strictly to Admins while permitting single-doc `get` on the sender's own `userUid`.
   - **`owner-firestore.rules`:** Locks `cambus-owner-114af` against unauthenticated `tenants` / `admins` collection listing while permitting single-doc `tenants/{slug}` `get` for pre-login subdomain/domain resolution.
   - **`database.rules.json`:**
     - `live_locations/$busId` and `tenants/$tenantId/live_locations/$busId` `.write` permits verified non-revoked `owner`, `superadmin`, or same-tenant `admin` / `driver` / `conductor` claims (allowing substitute relief crew across campus buses while enforcing `activeBroadcaster.email === auth.token.email`). Students can never write telemetry.
     - Student `.read` is strictly limited to `auth.token.assignedBusId == $busId` within the same `tenantId`.
     - `tenants/$tenantId/active_sos/$alertId` and `tenants/$tenantId/sos_cooldowns/$uid` enforce atomic 60-second cooldown (`now`), `auth.uid` ownership, and Admin-only `.read` / `.update` resolution.
     - `meta/configVersion` `.write` requires non-revoked `admin` / `owner` / `superadmin` of that tenant.
   - **Backend Serverless APIs (`api/_security.js`):** Perform pure local cryptographic RS256 JWT signature checks using cached Google X.509 public certs (`0` external `accounts:lookup` calls on telemetry/maps/claims routes) and verify tenant origin allowlists + rate limits.

---

## 3. Role Matrix

| Capability | Student | Driver / Conductor | Campus Admin | Platform Owner |
|---|---|---|---|---|
| **Portal Path (Lazy Split)** | `/student/*` (Fixed Transit Blue) | `/driver/*` (Lazy) | `/admin/*` (Lazy) | `/owner/*` (Lazy + Isolated Firebase) |
| **Digital TOTP QR Pass** | ✅ View own (15s/TOTP + device lock) | ❌ | ❌ | ❌ |
| **Scan & Verify Boarding** | ❌ | ✅ Camera / manual + `+1/-1` | ✅ Camera / manual | ❌ |
| **Broadcast Bus GPS (RTDB)** | ❌ | ✅ Same-tenant buses (priority crew + relief sub) | ✅ Same-tenant fleet | ✅ All |
| **Track Bus Location (RTDB)** | ✅ Own `assignedBusId` only (`0` HTTP polls) | ✅ Assigned/active bus | ✅ Full same-tenant fleet + on-demand maps | ✅ All |
| **Trigger Emergency SOS** | ✅ Own 2s hold + 60s server cooldown | ✅ Own 2s hold + 60s server cooldown | ❌ Receive & Resolve (`AdminSosBanner`) | ❌ |
| **Manage Fleet / Routes / Students / Staff** | ❌ | ❌ | ✅ Same tenant | ✅ Cross-tenant directory |
| **Manage Campus Map & Settings** | ❌ | ❌ | ✅ Map provider/zoom/hardware (no color picker) | ✅ Includes tenant `brandColor` |
| **Provision / Suspend Campuses** | ❌ | ❌ | ❌ | ✅ Exclusive (`cambus-owner-114af`) |
