# Institutional Pilot Proposal — Cambus Connect Campus Transit OS

**Prepared For:** Principal / Campus Director / Head of Transport Operations  
**Pilot Duration:** 30-Day Zero-Risk Live Campus Trial  
**Deployment Window:** 48 Hours from Roster Receipt  

---

## 1. Executive Summary

College transport teams face three recurring operational hurdles every semester: **lack of live bus visibility**, **paper pass & forwarded-screenshot fraud**, and **expensive dedicated GPS hardware contracts**.

**Cambus Connect Enterprise** solves all three in a unified software-first platform:
- **Zero Mandatory Hardware Capex:** Drivers transmit real-time GPS directly via smartphone or an installed **MapmyIndia / Traccar / AIS-140** hardware gateway (`₹0` mandatory hardware capex).
- **Fraud-Proof 15-Second Digital Bus Pass:** Student passes cryptographically regenerate via SHA-256 TOTP with server clock sync and an enforced **24-hour single-device binding lock** to defeat screenshot sharing and proxy boarding.
- **Dedicated College Subdomain & Ultra-Low Cloud Economics:** Each college receives an isolated branded environment (`<college>.cambusconnect.in` or custom domain) backed by Direct Firebase RTDB streaming (**`0` HTTP polling**), instant `10-byte` `meta/configVersion` caching, and **$0 OpenStreetMap Leaflet** + on-demand Admin Fleet Maps (`<$3/month` marginal Firebase cost per college; scaling to **10,000–50,000+ concurrent students and 500+ buses**).

---

## 2. Operational Pain Points Addressed

| Campus Challenge | Current Manual Workflow | Cambus Connect Solution |
|---|---|---|
| **Uncertain Bus Arrivals** | Students call drivers/office repeatedly every morning | Immediate Student Live Map + Telemetry Bar (`Status`, `Bus No`, `RTO No`, `Speed`, `Last Updated`, `Nearest Stop`) |
| **Pass & Photo Sharing** | Static printed cards or WhatsApp screenshots | **15-second rotating SHA-256 TOTP QR pass** + **24-hour single-device lock** |
| **Repeat Boarding / Proxy** | Visual glancing at crowded bus doors | Camera scanner verifies TOTP in `<1 sec` + configurable anti-passback lockout |
| **Admin Fleet Blindness** | Cluttered maps slow down slow office PCs | **Emerald Heights-style Fleet Console** (`List`/`Grid`, KPI strip & on-demand **Map** / **Route** modals) |
| **High Tracker & Cloud Bills** | `~$270/mo` uncached polling/maps or `₹6,000/bus` boxes | Direct RTDB + `configVersion` caching (**`$20/mo` shared Vercel Pro + `<$3/mo` per college**) |

---

## 3. Proposed 30-Day Campus Pilot Scope

| Pilot Parameter | Recommended Trial Scope |
|---|---|
| **Fleet Cohort** | **2 to 5 selected college buses** across high-demand routes |
| **Passenger Cohort** | **50 to 200 pilot students** (via bulk CSV roster import in `<5 min`) |
| **Campus Domain** | Dedicated `<college-slug>.cambusconnect.in` or custom institutional domain |
| **Driver Devices** | Driver or Conductor smartphones with priority failover (`Primary > Secondary`) |
| **Training Needed** | 15-minute orientation for Transport Admin + Drivers using included Quick-Start Cards |

### 48-Hour Launch Schedule
1. **Hours 0–12 (Provisioning):** Platform Owner provisions `<college>.cambusconnect.in`, configures Custom Claims isolation, and creates Transport Admin access.
2. **Hours 12–24 (Configuration):** Transport Admin imports the pilot Student CSV (`sample_pilot_students.csv`), adds bus routes & stops, and activates crew accounts.
3. **Hours 24–48 (Dry Run & Go-Live):** Pilot drivers verify live RTDB broadcast + nearest-stop tracking + optical QR pass scanning + 2s hold **Emergency SOS** alerts; pilot students view live route maps and digital passes (`181.56 kB` fast mobile bundle).

---

## 4. 30-Day Pilot Evaluation Scorecard

| KPI | Target Benchmark | How Verified |
|---|---|---|
| **Boarding Scan Time** | `< 1 second` per student | Measured at bus entry during morning pickup |
| **Screenshot / Proxy Fraud** | `0%` invalid photo acceptance | Rotating TOTP expiry + 24h device lock + boarding audit logs |
| **Student Load & Live Latency** | Sub-second RTDB tracking (`0` HTTP polls) | Student Track map + telemetry bar on mobile browsers |
| **Admin Onboarding Efficiency** | Full pilot roster imported in `< 5 minutes` | Bulk CSV validation tool + custom schema editor |

---

## 5. Transparent Annual SaaS Plans (Post-Pilot Scale-Up)

*Zero hardware lock-in. Direct Firebase RTDB + `10-byte` `meta/configVersion` caching keep infrastructure under `$3/month` per institution (`>95%` gross margin).*

| Plan Tier | Annual Price | Capacity Limits | Key Capabilities Included |
|---|---|---|---|
| **Starter** | **₹12,000 / year** | Up to **500 students** & **10 buses** | Dedicated subdomain, Direct RTDB live map, rotating QR pass, 24h device lock, Driver scanner |
| **Standard ★** *(Recommended)* | **₹36,000 / year** | Up to **2,000 students** & **30 buses** | Everything in Starter + Priority Driver/Conductor failover, Admin Fleet Console, Bulk CSV import, 4-tab shift CSV exports, optional MapmyIndia/Traccar sync |
| **Enterprise** | **₹1,20,000 / year** | Up to **10,000+ students** & **Unlimited buses** | Multi-campus support, custom domain, dedicated Firebase project option, mobile bundle & priority SLA |

---

## 6. Pilot Approval Sign-Off

| Role | Name & Designation | Signature / Approval | Date |
|---|---|---|---|
| **Institution Approver** | Principal / Director | _______________________ | ____/____/202_ |
| **Transport Coordinator** | Head of Transport | _______________________ | ____/____/202_ |
| **Campus IT Reviewer** | Systems / IT Admin | _______________________ | ____/____/202_ |
| **Cambus Connect Lead** | Pilot Coordinator | _______________________ | ____/____/202_ |
