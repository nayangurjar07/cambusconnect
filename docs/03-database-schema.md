# Cambus Connect — Database Schema (`03-database-schema.md`)

## 1. Multi-Tenant Partitioning Model
- **Primary / Dedicated Campus Firebase:** Root operational collections (`users`, `students`, `buses`, `routes`, `trips`, `daily_boardings`, `submitted-boardings`, `notifications`, `sos_alerts`, `lost-items`, `support-queries`, `driverSessions`, `settings`).
- **Owner Control Plane (`cambus-owner-114af`):** Dedicated isolated `tenants/{slug}`, `tenants/{slug}/admins/{email}`, and `users/{email}` protected by [`owner-firestore.rules`](file:///c:/Users/07nay/Desktop/crazy/cambus%20saas%20web%20dev%20webiste/owner-firestore.rules).
- **Shared Multi-Tenant Partitions:** Tenant-scoped subcollections under `tenants/{tenantId}/*` resolved transparently via `tenantCollection()` and `tenantDoc()` in `src/config/firebase.js`.

---

## 2. Cloud Firestore Collections

### `users/{email}` (Operations Directory & Role Source of Truth)
Stores Admins, Drivers, Conductors, Staff, and user directory records. Writes trigger `syncUserClaimsOnUserWrite` in `functions/index.js` to set Firebase Auth Custom Claims (`{ role, tenantId, assignedBusId, revoked }`).
```json
{
  "name": "Rajesh Sharma",
  "email": "driver1@campus.edu",
  "role": "driver",
  "roleTier": "primary",
  "staffRoleLabel": "Primary Driver",
  "assignedBus": "12",
  "assignedBusId": "bus_doc_id",
  "tenantId": "campus-alpha",
  "phone": "+91 9876543210",
  "licenseNumber": "MP-09-2026-001",
  "status": "Active",
  "createdAt": "Timestamp",
  "updatedAt": "Timestamp"
}
```
**Role Constraints:** Each `busNumber` supports at most one `primary` and one `secondary` user per role (`driver` or `conductor`), enforced by `validateStaffRoleConflict()` in `src/services/workforce.js`.

---

### `students/{email}` (or `tenants/{tenantId}/students/{email}`)
Stores student transit pass credentials, device session lock, and boarding metadata. Writes trigger Cloud Function Custom Claims sync (`syncUserClaimsOnStudentWrite` / `syncUserClaimsOnTenantStudentWrite`).
```json
{
  "name": "Aarav Sharma",
  "email": "aarav@campus.edu",
  "collegeId": "0827CS211001",
  "rollNumber": "0827CS211001",
  "phone": "+91 9876543210",
  "busNumber": "12",
  "assignedBusId": "bus_doc_id",
  "assignedRoute": "Route 1 - Super Corridor",
  "tenantId": "campus-alpha",
  "passStatus": "Active",
  "status": "Active",
  "passValidity": "2027-06-30",
  "qrSecret": "sec_b3f9104a...",
  "activeDeviceSessionId": "dev_92af...",
  "deviceSwitchLockedUntil": "ISO-8601",
  "passId": "PASS-2026-0827"
}
```

---

### `buses/{busId}`
Stores fleet vehicles, crew assignments, capacity/headcount, and metadata.
```json
{
  "number": "12",
  "registrationNumber": "MP-09-FA-1012",
  "route": "Vijay Nagar - Campus",
  "routeId": "route_1",
  "tenantId": "campus-alpha",
  "capacity": 45,
  "headcount": 28,
  "status": "On Time",
  "primaryDriver": { "name": "Rajesh Sharma", "email": "driver1@campus.edu", "phone": "+91 9876543210" },
  "secondaryDriver": { "name": "Amit Verma", "email": "subdriver1@campus.edu", "phone": "+91 9876543211" },
  "primaryConductor": { "name": "Suresh Patel", "email": "cond1@campus.edu", "phone": "+91 9876543212" },
  "secondaryConductor": null,
  "driverEmails": ["driver1@campus.edu", "subdriver1@campus.edu"],
  "conductorEmails": ["cond1@campus.edu"],
  "updatedAt": "Timestamp"
}
```

---

### `settings/campusProfile` & `tenants/{tenantId}`
Stores tenant branding, active `customDomains`, fleet telemetry intervals, pass lockout duration, and dynamic map configuration (`mapProvider`, `tileUrl`, `defaultZoom`, `mapCenter`).
```json
{
  "id": "campus-alpha",
  "slug": "campus-alpha",
  "status": "active",
  "customDomains": ["transit.campus-alpha.edu"],
  "mapProvider": "leaflet",
  "tileUrl": "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  "defaultZoom": 13,
  "mapCenter": { "lat": 22.7196, "lng": 75.8577 },
  "branding": {
    "name": "Campus Alpha Institute",
    "shortName": "ALPHA",
    "colors": { "primary": "#2563eb" }
  },
  "settings": {
    "telemetryIntervalSec": 5,
    "passLockoutMinutes": 240,
    "autoVerifyBoardings": true,
    "mapProvider": "leaflet",
    "tileUrl": "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    "defaultZoom": 13
  }
}
```
*Note: Optional `branding.colors.primary` is configurable exclusively by the Platform Owner on `/owner/tenants` and used only as a subtle header badge accent in Admin/Driver portals; `/login` and `/student/*` remain locked to fixed Enterprise Transit Blue (`#1E40AF` / `#2563EB`). Encrypted hardware GPS credentials live separately in Admin-only `settings/tracking`.*

---

### `routes/{routeId}`, `trips/{tripId}`, `daily_boardings/{id}`, `submitted-boardings/{id}` & `sos_alerts/{alertId}`
- `routes`: Route codes (`R-01`) and ordered stop coordinates (`{ name, lat, lng, time }`) used for nearest-stop Haversine matching (`getNearestRouteStop()`).
- `trips`: Single-field indexed (`studentId == email`) boarding logs queried cleanly without composite indexes via `getStudentTripsCount()`.
- `daily_boardings` & `submitted-boardings`: Shift-audit records exported to CSV from Admin Shift Logs.
- `sos_alerts`: Permanent audit log (`userUid`, `userName`, `role`, `phone`, `busId`, `busNumber`, `lat`, `lng`, `locationSource`, `status: 'active' | 'acknowledged' | 'resolved'`, `timestamp`). Single-doc `get` permitted for own `userUid`; `list` & resolution strictly Admin.

---

## 3. Firebase Realtime Database (`RTDB`)

### `live_locations/{busId}` & `tenants/{tenantId}/live_locations/{busId}`
Primary real-time streaming path consumed directly by Student Track (`subscribeToLiveBusRTDB`) and Admin Fleet Console (`subscribeToAllLiveBusesRTDB`), enforcing strict schema & claim validation in `database.rules.json`:
```json
{
  "busId": "bus_doc_id",
  "busNumber": "12",
  "tenantId": "campus-alpha",
  "active": true,
  "lat": 22.719568,
  "lng": 75.857727,
  "speed": 34,
  "heading": 90,
  "accuracy": 8,
  "timestamp": 1763214720000,
  "activeBroadcaster": {
    "email": "driver1@campus.edu",
    "name": "Rajesh Sharma",
    "role": "driver",
    "roleTier": "primary",
    "priority": 1
  }
}
```
Stopping telemetry writes `{ "active": false, "stoppedAt": <epochMs>, "speed": 0, ... }`.

### `meta/configVersion` & `tenants/{tenantId}/meta/configVersion`
Lightweight **10-byte** integer counter incremented by `bumpTenantConfigVersion()` whenever Admin or Owner settings change. Browsers subscribe to this single RTDB number so cached `localStorage` configs incur **0 Firestore reads** unless `configVersion` advances.

### `tenants/{tenantId}/active_sos/{alertId}` & `tenants/{tenantId}/sos_cooldowns/{uid}`
Zero-polling emergency alert stream pushed directly to open & background Admin tabs (`AdminSosBanner.jsx`). Atomic multi-path `rtdbUpdate()` writes `sos_cooldowns/$uid` (`now` server timestamp) alongside `active_sos/$alertId`, enforcing a strict 60-second anti-spam cooldown in `database.rules.json` while restricting `.read` / `.update` strictly to Admin/Owner claims.
