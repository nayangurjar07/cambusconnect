# 5-Minute Live College Showcase Demo Script

Use this interactive script right after playing `Cambus_Connect_Showcase_Demo.mp4` or walking through `CambusConnect_Executive_Pitch_Deck.pptx`.

---

## Pre-Demo 2-Minute Check
1. **Browser Tab 1:** Platform Owner Portal signed in (`https://cambusconnect.in/owner/dashboard`).
2. **Browser Tab 2:** College Admin Portal ready (`https://<college>.cambusconnect.in/admin/track`) + `sample_pilot_students.csv` ready.
3. **Phone 1 (Driver Device):** Logged into Driver Console (`Bus #12`).
4. **Phone 2 (Student Device):** Logged in as pilot student (`/student/home` & `/student/track`).

---

## Minute 0:00 – 1:00 | Act 1: Owner Provisioning & Custom Domain Isolation
- **Screen:** Show **Tab 1 (Owner Portal)** (lazy-loaded strictly for the Platform Owner; never downloaded by students in DevTools).
- **Say:** *"Every campus joining Cambus Connect gets dynamic subdomain or custom-domain routing — for example `demo.cambusconnect.in` — enforced server-side with Firebase Custom Claims (`tenantId`) and zero hardcoded configs."*
- **Action:** Show the Tenant directory where Campus Name, Slug, Optional Brand Accent, Custom Domain, and Admin credentials provision cleanly without code redeploys.

## Minute 1:00 – 2:15 | Act 2: Emerald Heights-Style Admin Fleet Console & On-Demand Map
- **Screen:** Switch to **Tab 2 (`/admin/track`)** on the college domain.
- **Say:** *"Your Transport Officer starts with an ultra-fast operational table & KPI strip — `Total Buses`, `Moving`, `Stopped / Offline`, and `Last Updated` — rather than burning bandwidth loading maps for idle vehicles."*
- **Action:**
  1. Toggle **List / Grid** view, filter by `Moving`, point out live **RTO No**, **Speed**, **Occupancy**, and Haversine **Nearest Stop**.
  2. Click **Map** on `Bus #12` (or **Full Fleet Map**) to pop open the on-demand live `<TransitMap />` modal (`0` map tiles were loaded until that click!).
  3. Jump to **Students → Import CSV** with `sample_pilot_students.csv` (`<5 min` full-campus onboarding).

## Minute 2:15 – 3:15 | Act 3: Driver Direct RTDB Broadcast & Crew Failover
- **Screen:** Hold up **Phone 1 (Driver Console)**.
- **Say:** *"Without spending ₹6,000 per bus on GPS hardware, the driver taps Start Tracking to stream telemetry into Firebase Realtime Database under strict `database.rules.json` rules — supporting both primary and substitute relief crew seamlessly."*
- **Action:** Tap **Start GPS Broadcast** on Driver Phone 1 and point to `Bus #12` updating instantly inside the Admin Fleet Console in Tab 2.

## Minute 3:15 – 4:15 | Act 4: Student Live Map, Rotating QR Pass & Live Emergency SOS
- **Screen:** Show **Phone 2 (Student Mobile Web, crisp `181.56 kB` split bundle in fixed Enterprise Transit Blue)**.
- **Say:** *"Students open `/student/track` and get the live map immediately with zero HTTP server polling — direct WebSocket updates from RTDB paired with live `Status`, `Bus No`, `RTO No`, `Speed`, `Last Updated`, and `Nearest Stop`. In an emergency, holding the 2-second SOS button alerts every open Admin tab instantly."*
- **Action:**
  1. Show `/student/track`, then tap **Show QR** (`/student/bus-pass`).
  2. Open **Scan Pass** on Driver Phone 1 and scan Student Phone 2's screen.
  3. Show the immediate **GREEN VALID PASS · +1 Headcount** confirmation (`<1s`).
  4. Hold the **SOS** button for 2 seconds to demonstrate the instant red Admin top banner + Web Audio chime + **View on Map** (`60s` server cooldown prevents prank spam).

## Minute 4:15 – 5:00 | Act 5: Anti-Fraud Proof & Economics Close
- **Action:** Scan the same pass a second time to show the **Anti-Passback Lockout**, and explain the 24-hour single-device binding lock and short cryptographic QR window.
- **Close:** *"Because Student tracking uses direct RTDB, 10-byte `meta/configVersion` caching, and OpenStreetMap / on-demand map controls, hosting scales cleanly to 10,000–50,000+ concurrent students at under `$3/month` marginal infra cost per campus."*
