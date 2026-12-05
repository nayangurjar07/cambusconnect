# Cambus Connect — Screens & UX Flows (`06-screens-ux-flows.md`)

All user interfaces strictly follow the **Enterprise Transit Blue** design system (`#1E40AF` / `#2563EB` accents on `#F8FAFC` canvas, `#0F172A` headings, `Inter` UI font, and `JetBrains Mono` for Bus No, RTO No, speeds, timestamps, and coordinates).

---

## 1. Universal Authentication & Student Flows (`/login`, `/student/*`)
- **Fixed Transit Blue Palette:** `/login` and `/student/*` are permanently locked to fixed Enterprise Transit Blue (`#1E40AF` / `#2563EB` on `#F8FAFC`) with zero dynamic theme CSS overrides.
- **Student Live Track (`/student/track`):**
  - Renders `<TransitMap />` immediately on load (`$0` Leaflet OpenStreetMap option or lazy-loaded Google Maps via `/admin/settings`) paired with a live telemetry header strip (`Status`, `Bus No`, `RTO No`, `Speed`, `Last Updated`, `Nearest Stop`).
  - Uses direct Firebase RTDB `subscribeToLiveBusRTDB()` with visibility auto-detach (**0** `/api/bus-location` HTTP polls).
- **Student Dashboard (`/student/home`), QR Bus Pass (`/student/bus-pass`) & SOS:**
  - Displays pass validity status pill, route summary, trip counter (`getStudentTripsCount` single-field cached query), TOTP cryptographic rotating QR pass with 24-hour single-device binding lock, and the 2-second hold + confirm **Emergency SOS** button (`SosEmergencyButton.jsx`).
- **Self-Service Pages (`/student/search`, `/student/notifications`, `/student/lost-found`, `/student/support`, `/student/profile`):** Route/stop discovery, route-filtered alerts, item recovery, and support ticketing.

---

## 2. Admin Fleet Operations Console (`/admin/*`, lazy-loaded)
1. **Live Fleet Console (`/admin/track` & `/admin/dashboard`):**
   - Emerald Heights-inspired **List/Grid First** operations console powered by direct RTDB (`subscribeToAllLiveBusesRTDB()`):
     - **4 KPI Cards:** `Total Buses`, `Moving` (speed > 2 km/h + active fix), `Stopped / Offline`, and `Last Updated` (live timestamp).
     - **Controls:** Instant search (`Bus No`, `RTO No`, `Route`, `Driver`), status pills (`All`, `Moving`, `Stopped`, `Offline`), **`List` / `Grid`** toggle, and **`Full Fleet Map`** modal button.
     - **Zero-Waste On-Demand Maps & Lazy SOS Banner:** Renders **0 map instances or tile downloads on load**; `<TransitMap />` mounts strictly inside modals when an admin clicks **Map** on a vehicle row, **Route**, or **Full Fleet Map**. Any open or background Admin tab receives instant red `AdminSosBanner` alerts (`9.15 kB` lazy chunk) with Web Audio chime, **View on Map**, **Acknowledge**, and **Resolve**.
2. **Fleet, Routes, Crew & Students (`/admin/buses`, `/admin/routes`, `/admin/staff`, `/admin/students`, `/admin/shifts`):**
   - Bus/RTO/Route CRUD, Primary & Secondary crew slot validation, bulk CSV student import (`<5 min` for full campus rosters), custom CSV schema editor, and 4-tab shift boarding logs with CSV export.
3. **Campus Settings (`/admin/settings`):**
   - Manages campus name, short code, map configuration (`mapProvider` toggle between Leaflet OpenStreetMap and Google Maps, custom `tileUrl`, `defaultZoom`, center coordinates), GPS cadence, and encrypted hardware GPS integrations (`Traccar`, `MapmyIndia`, `Custom API`). Color pickers are intentionally removed from Tenant Admin.

---

## 3. Driver & Conductor Field Console (`/driver/*`, lazy-loaded)
1. **Telemetry Cockpit (`/driver/dashboard`):** Auto-selects assigned bus, activates WakeLock GPS broadcast to RTDB / `/api/bus-location`, enforces 4-tier crew priority with automatic Standby mode, tracks active watchers cleanly, and includes the 2s hold **Emergency SOS** button (`SosEmergencyButton.jsx`).
2. **Field QR Verification Terminal (`/driver/scan-pass`):** Dual-engine optical scan (`BarcodeDetector` + `jsQR` / `Html5Qrcode`), sub-second pass validation with atomic occupancy counter (`+1/-1/Verify`), CSV boarding export, and shift anti-passback lockout.
3. **Schedule & Alerts (`/driver/schedule`, `/driver/alerts`):** Stop checklist progression and 1-tap delay/breakdown/capacity broadcasts.

---

## 4. Platform Owner Console (`/owner/*`, lazy-loaded & isolated)
- Hosted in separate lazy chunks on the isolated Owner Control Plane Firebase (`OwnerLogin`, `OwnerDashboard`, `OwnerTenants`, `OwnerSettings`).
- Provisions `<slug>.cambusconnect.in` or custom domain tenants, manages plan tiers, and sets the optional Owner-only tenant `brandColor` accent.
