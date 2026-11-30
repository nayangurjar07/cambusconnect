# Cambus Connect — College Showcase & Pilot Trial Kit

Welcome to the complete **Cambus Connect Enterprise** presentation and college trial starter kit. Everything in this folder uses verified architecture specs and neutral demo data so you can present confidently to College Management, Principals, Transport Heads, and IT Teams.

---

## Included Showcase Assets

| Deliverable | File | Purpose & Audience |
|---|---|---|
| **Demo Video (1080p MP4)** | `Cambus_Connect_Showcase_Demo.mp4` | 52-second Full HD motion walkthrough of all 4 portals (Student, Driver APK, Admin, Owner) |
| **Pitch & Overview Deck** | `Cambus_Connect_College_Showcase.pptx` | 12-slide widescreen presentation combining verified UI mockups, anti-fraud QR specs, pricing, and 30-day pilot roadmap |
| **Management Proposal** | `01_College_Pilot_Proposal.md` | Formal 30-day pilot proposal (2–5 buses, 50–200 students) with ROI, hardware savings, KPI scorecard, and sign-off table |
| **Live Demo Script** | `02_5Min_Live_Demo_Script.md` | Step-by-step live walkthrough (Owner -> Admin -> Driver Android APK -> Student -> Anti-fraud proof) |
| **Launch & Setup Checklist** | `03_College_Trial_Deployment_Checklist.md` | Technical checklist covering Firebase rules/functions, subdomain DNS, Android APK bundle, and pilot prep |
| **User Reference Cards** | `04_User_Quick_Start_Guides.md` | Quick-start onboarding sheets for Transport Admins, Bus Drivers/Conductors, and Students |
| **IT Security Brief** | `05_Security_Architecture_Brief.md` | Technical overview of 15s SHA-256 TOTP passes, 24h device lock, `/tenants/{slug}/*` isolation, API auth, and Android hardening |
| **Sample Roster CSV** | `sample_pilot_students.csv` | Pre-formatted 10-student demo file ready for live 1-click Bulk CSV Import inside the Admin Portal |

---

## Recommended College Presentation Flow (15 Minutes Total)

1. **Open with the Demo Video (`0:52`)**: Play `Cambus_Connect_Showcase_Demo.mp4` to immediately show live bus maps, Android tracking, 15s rotating passes, and multi-campus dashboards.
2. **Walk Through the Deck (`6 mins`)**: Present `Cambus_Connect_College_Showcase.pptx`, highlighting zero hardware capex (`₹0` per bus vs `₹5,000–₹8,000` GPS hardware) and anti-fraud controls.
3. **Run the 5-Minute Live Demo (`5 mins`)**: Follow `02_5Min_Live_Demo_Script.md` — import `sample_pilot_students.csv` live, broadcast GPS from the Driver Android app, scan the rotating 15-second QR code, and demonstrate screenshot rejection.
4. **Leave Behind the Pilot Pack (`3 mins`)**: Share `01_College_Pilot_Proposal.md` with Transport Management and `05_Security_Architecture_Brief.md` with Campus IT for 30-day pilot sign-off.
