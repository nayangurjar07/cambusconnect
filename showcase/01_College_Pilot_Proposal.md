# Institutional Pilot Proposal — Cambus Connect Campus Transit OS

**Prepared For:** Principal / Campus Director / Head of Transport Operations  
**Pilot Duration:** 30-Day Zero-Risk Live Campus Trial  
**Deployment Window:** 48 Hours from Roster Receipt  

---

## 1. Executive Summary

College transport teams face three recurring operational hurdles every semester: **lack of live bus visibility**, **paper pass & forwarded-screenshot fraud**, and **expensive dedicated GPS hardware contracts**.

**Cambus Connect Enterprise** solves all three in a unified software-first platform:
- **Zero Mandatory Hardware Capex:** Drivers transmit real-time GPS directly from a lightweight **Native Android APK** with background WakeLock tracking (`₹0` onboard GPS hardware cost; optional integration with existing MapmyIndia hardware is also built in).
- **Fraud-Proof 15-Second Digital Bus Pass:** Student passes cryptographically regenerate every **15 seconds** via SHA-256 TOTP with server clock sync and an enforced **24-hour single-device binding lock** to eliminate screenshot sharing and proxy boarding.
- **Dedicated College Subdomain:** Your institution receives its own branded, isolated environment (`<college>.cambusconnect.in`) backed by tenant-partitioned Firebase Firestore and Realtime Database namespaces.

---

## 2. Operational Pain Points Addressed

| Campus Challenge | Current Manual Workflow | Cambus Connect Solution |
|---|---|---|
| **Uncertain Bus Arrivals** | Students call drivers/office repeatedly every morning | Live bus map, route status & stop-by-stop pickup view on Web & Android |
| **Pass & Photo Sharing** | Static paper cards or WhatsApp pass screenshots | **15-second rotating SHA-256 QR pass** + **24-hour single-device lock** |
| **Repeat Boarding / Proxy** | Manual visual glancing at crowded bus doors | Driver camera scanner verifies TOTP in `<1 sec` + configurable anti-passback lockout |
| **GPS Hardware Failures** | ₹5,000–₹8,000/bus boxes + SIM plans + wiring issues | Foreground Android GPS service with 4-role priority failover (Driver/Conductor) |
| **Semester Data Overload** | Manual Excel sheets & register headcounts | **1-click Bulk CSV import**, shift rosters, and live headcount telemetry |

---

## 3. Proposed 30-Day Campus Pilot Scope

To prove operational speed and student satisfaction without disrupting existing routes:

| Pilot Parameter | Recommended Trial Scope |
|---|---|
| **Fleet Cohort** | **2 to 5 selected college buses** across high-demand routes |
| **Passenger Cohort** | **50 to 200 pilot students** (via CSV roster import) |
| **Campus Domain** | Dedicated `<college-slug>.cambusconnect.in` portal |
| **Driver Devices** | Driver or Conductor Android smartphones running `LocationForegroundService` |
| **Training Needed** | 15-minute orientation for Transport Admin + Drivers using included Quick-Start Cards |

### 48-Hour Launch Schedule
1. **Hours 0–12 (Provisioning):** Platform Owner provisions your `<college>.cambusconnect.in` portal and establishes Transport Admin login credentials.
2. **Hours 12–24 (Configuration):** Transport Admin uploads the pilot student CSV (`sample_pilot_students.csv` schema), adds the 2–5 pilot bus routes & stop schedules, and activates driver accounts.
3. **Hours 24–48 (Dry Run & Go-Live):** Pilot drivers install the Android APK and run one live test trip with route stops + QR scanning; pilot students log in and activate their rotating QR passes.

---

## 4. 30-Day Pilot Evaluation Scorecard

At the end of Day 30, leadership evaluates the pilot on four measurable criteria:

| KPI | Target Benchmark | How Verified |
|---|---|---|
| **Boarding Scan Time** | `< 1 second` per student | Measured at bus entry during morning pickup |
| **Screenshot / Proxy Fraud** | `0%` invalid photo acceptance | 15s TOTP expiry + 24h device lock + boarding audit logs |
| **GPS Telemetry Continuity** | Continuous live updates across route trips | Driver foreground service + automatic Conductor failover |
| **Admin Onboarding Efficiency** | Full pilot roster imported in `< 5 minutes` | Bulk CSV validation tool in Admin Students dashboard |

---

## 5. Transparent Annual SaaS Plans (Post-Pilot Scale-Up)

*Zero hardware lock-in. Smart Express RAM caching & RTDB/Firestore Eco Mode keep infrastructure lightweight.*

| Plan Tier | Annual Price | Capacity Limits | Key Capabilities Included |
|---|---|---|---|
| **Starter** | **₹12,000 / year** | Up to **500 students** & **10 buses** | Dedicated subdomain, live GPS map, 15s QR pass, 24h device lock, Driver scanner |
| **Standard** *(Recommended)* | **₹36,000 / year** | Up to **2,000 students** & **25 buses** | Everything in Starter + Priority Driver/Conductor failover, Bulk CSV import, shift analytics, optional MapmyIndia GPS sync |
| **Enterprise** | **₹1,20,000 / year** | Up to **10,000 students** & **100+ buses** | Multi-campus support, custom domain/white-label branding, custom reports, dedicated SLA |

---

## 6. Pilot Approval Sign-Off

| Role | Name & Designation | Signature / Approval | Date |
|---|---|---|---|
| **Institution Approver** | Principal / Director | _______________________ | ____/____/202_ |
| **Transport Coordinator** | Head of Transport | _______________________ | ____/____/202_ |
| **Campus IT Reviewer** | Systems / IT Admin | _______________________ | ____/____/202_ |
| **Cambus Connect Lead** | Pilot Coordinator | _______________________ | ____/____/202_ |
