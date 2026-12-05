# Cambus Connect — User Quick-Start Reference Cards

Share these concise quick-start guides with Transport Administrators, Drivers/Conductors, and Students.

---

## Card 1: For Transport Administrators (Web Command Center)

**Login URL:** `https://<your-college>.cambusconnect.in` (Select **Admin** tab)

### Daily & Setup Workflow
1. **Fleet Operations Console (`/admin/track` & `/admin/dashboard`):**
   - Monitor live KPI counts (`Total Buses`, `Moving`, `Stopped / Offline`, `Last Updated`), search by Bus No / RTO No / Driver, toggle **List / Grid**, and inspect each bus's Haversine **Nearest Stop**.
   - Click **Map** on any bus row (or **Full Fleet Map**) to open an interactive live `<TransitMap />` modal on demand.
2. **Add Buses, Routes & Staff Crew:** Create vehicles, bind sequential stops/times, and assign **Primary** and **Secondary (Substitute)** drivers and conductors cleanly.
3. **Bulk Import Students (CSV):** Go to **Students → Import CSV** with columns `name,email,collegeId,phone,parentPhone,busRoute,pickupStop,assignedBusNumber,passValidity,status` (`YYYY-MM-DD`).
4. **Configure Map & Campus Policies (`/admin/settings`):** Set institute name, map center coordinates, default zoom, and choose **Leaflet OpenStreetMap (`$0`)** or **Google Maps**. Changes sync instantaneously across logged-in devices via RTDB `meta/configVersion`.
5. **Emergency SOS & Fraud Control:** Open Admin tabs (including background tabs) trigger an instant red banner + chime on any Student/Driver 2s hold **Emergency SOS** with **View on Map**, **Acknowledge**, and **Resolve**. Suspend passes immediately, export **4-Tab Shift Logs** to CSV, or authorize 24-hour device resets upon verified phone replacement.

---

## Card 2: For Bus Drivers & Conductors

**Access:** Open Cambus Connect → Select **Driver** tab → Sign in with assigned Email & Password.

### During Shift Operations
1. **Start Live Telemetry (`/driver/dashboard`):** Confirm your assigned bus and tap **Start GPS Broadcast**. Primary Driver holds broadcast priority; Secondary Drivers or Conductors act seamlessly as relief backup without RTDB rule conflicts.
2. **Scan Student Passes (`/driver/scan-pass`):** Verify the student's rotating **15-second QR Pass** (`<1s` optical scan with `Check-In +1`, `Check-Out -1`, or `Verify Only`) and export daily boarding CSV logs when needed.
3. **One-Tap Route Advisories & Emergency SOS (`/driver/alerts` & `/driver/dashboard`):** Send Traffic Delay, Bus Full, or Mechanical Breakdown notices directly to Admin and route students, or press-and-hold **SOS** (`2s`) with automatic bus GPS fallback in emergencies.
4. **End Shift:** Tap **Stop Broadcast** cleanly at trip completion to mark telemetry offline and conserve battery.

---

## Card 3: For Students (Mobile Web & App)

**Access:** Visit `https://<your-college>.cambusconnect.in` (fixed Enterprise Transit Blue UI) → Select **Student** tab → Sign in via College ID, Email, or Google SSO.

### Everyday Commuter Guide
1. **Live Track (`/student/track`):** Opens directly to your assigned bus's live map paired with real-time **Status**, **Bus No**, **RTO No**, **Speed**, **Last Updated**, and **Nearest Stop** telemetry (`0` wasted polling).
2. **Show Digital QR Pass (`/student/bus-pass`):** Keep mobile data active so your dynamic cryptographic QR token stays synchronized. **Do not share screenshots** — screenshots expire within seconds and lock on scan.
3. **Emergency SOS (`/student/home` & `/student/track`):** Press and hold the **SOS** button for 2 seconds (1-tap confirm fallback) to alert Campus Admins instantly with live GPS or bus coordinates (`60s` anti-spam cooldown).
4. **Single-Device Protection:** Logging in on a second device triggers a **24-hour device switch cooldown**; contact your Campus Transport Desk for verified phone changes.
