# 5-Minute Live College Showcase Demo Script

Use this word-for-word interactive script right after playing `Cambus_Connect_Showcase_Demo.mp4` or walking through `Cambus_Connect_College_Showcase.pptx`.

---

## Pre-Demo 2-Minute Check (Before Stepping Into the Room)
1. **Browser Tab 1:** Owner Portal signed in (`cambusconnect.in/owner` or local host).
2. **Browser Tab 2:** College Admin Portal ready (`<college>.cambusconnect.in/admin`) + `sample_pilot_students.csv` accessible on Desktop.
3. **Phone 1 (Driver Device):** Android APK logged into a pilot Driver account (`Bus #12`).
4. **Phone 2 (Student Device):** Mobile Web or Student view logged in as pilot student (`Aarav Sharma • 0827CS231042`).
5. **Tip:** Keep another tab logged in ONLY for backup — never share personal credentials on screen.

---

## Minute 0:00 – 1:00 | Act 1: Owner Provisioning & Subdomain Isolation
- **Screen:** Show **Tab 1 (Owner Portal)**.
- **Say:** *"Every college joining Cambus Connect receives its own isolated portal subdomain — for example `demo.cambusconnect.in` — inside our multi-tenant cloud. Let me show you how fast a new college goes live."*
- **Action:** Point to the Campus Tenant provisioning form where Campus Name, Slug, Plan Tier, and Admin Email/Password create both the isolated `/tenants/{slug}` workspace and the College Admin login automatically in one click — no developers or server restarts needed.

## Minute 1:00 – 2:15 | Act 2: Admin Fleet Map & 1-Click CSV Import
- **Screen:** Switch to **Tab 2 (Transport Admin Dashboard)** on the college subdomain.
- **Say:** *"This is what your Transport Officer sees every morning: every active bus on the map, live headcounts, and instant missing-GPS signal alerts."*
- **Action:**
  1. Show the live fleet overview and route list (`Bus #12 — Route R4`).
  2. Open **Students -> Bulk CSV Import**, select `sample_pilot_students.csv`, and show the instant preview/validation of columns (`name`, `email`, `collegeId`, `busRoute`, `pickupStop`, `assignedBusNumber`, `passValidity`, `status`).
  3. **Say:** *"Your entire semester transport list uploads cleanly in seconds instead of managing Excel files all year."*

## Minute 2:15 – 3:15 | Act 3: Driver Android APK (Zero-Hardware GPS + Failover)
- **Screen:** Hold up **Phone 1 (Driver Android App)**.
- **Say:** *"Notice we didn't have to wire a ₹6,000 GPS box inside the bus. Our native Android Foreground Service broadcasts encrypted telemetry reliably even when the driver locks the screen or puts the phone on the dashboard. And if the main driver changes shifts, the Secondary Driver or Conductor automatically takes over GPS broadcast priority."*
- **Action:** Tap **Start Route / GPS Broadcast** on Driver Phone 1 and point to the bus marker updating live on the Admin map in Tab 2.

## Minute 3:15 – 4:15 | Act 4: Student Live Map & 15-Second TOTP QR Verification
- **Screen:** Show **Phone 2 (Student Mobile Screen)** side-by-side with **Phone 1 (Driver Scanner)**.
- **Say:** *"On the student side, students track Bus #12 approaching their stop and pull up their Digital Bus Pass. Watch closely at the countdown ring around the QR code — it cryptographically regenerates every 15 seconds."*
- **Action:**
  1. Show **Live Track** view (`Route R4 • Bus #12 • Stops Timeline`), then tap to **Digital Bus Pass**.
  2. Open **QR Scanner** on Driver Phone 1 and scan Student Phone 2's screen.
  3. Show the immediate **GREEN VALID PASS • +1 Headcount** confirmation on the Driver terminal and the updated boarded count on the Admin screen.

## Minute 4:15 – 5:00 | Act 5: Anti-Fraud Proof & Wrap-Up
- **Say:** *"Now watch what happens if a student tries the two oldest tricks on campus: (1) taking a screenshot and WhatsApping it to a friend, or (2) trying to scan the same pass twice at the door for someone behind them."*
- **Action (or Explain Live):**
  - **Duplicate Scan Demo:** Immediately scan the same Student QR code a second time -> Driver terminal blocks it via **Anti-Passback Cooldown**!
  - **Device Lock Explanation:** Mention that switching phones triggers an enforced **24-hour single-device cooldown**, and any screenshot older than the **15-second TOTP window** (plus ±1 step sync tolerance) fails cryptographic verification automatically.
- **Close:** *"We can spin up this exact environment for 2 to 5 of your college buses this week for a free 30-day pilot. Which routes should we start with?"*
