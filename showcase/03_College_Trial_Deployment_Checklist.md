# College Trial Deployment & Pre-Demo Checklist

Follow these steps to prepare a live, clean college trial environment with your hosted domain (`<college>.cambusconnect.in`) and Android Driver/Student APK.

---

## Phase 1: Backend & Cloud Security Verification
Verify the latest hardened rules and serverless/API configuration are active before onboarding campus users:

1. **Deploy Updated Firebase Rules & Functions** (from `cambus saas web dev webiste` project root):
   - Deploy `firestore.rules` (enforces `/tenants/{tenantId}/*` isolation, `isTenantAdmin`, and read/write role boundaries).
   - Deploy `database.rules.json` (locks Realtime Database `live_locations` writes strictly to authenticated bus drivers and platform/tenant admins).
   - Deploy `functions` if using Cloud Functions for Firebase.
2. **Verify Required Environment Variables (`.env`):**
   - `FIREBASE_SERVICE_ACCOUNT` / Admin SDK credentials properly configured on your Node/Vercel server (`server.js` / `api/*`).
   - `MAPMYINDIA_CLIENT_ID` / encryption secret set if a college wants optional hardware GPS integration (`api/save-settings.js`).
   - `ALLOWED_ORIGINS` / CORS settings include `https://<college>.cambusconnect.in` and `https://cambusconnect.in`.
3. **Production Web Build Check:**
   ```powershell
   npm run build
   npm run start
   ```
   Confirm `vite build` succeeds cleanly with zero errors.

---

## Phase 2: Subdomain DNS & Tenant Provisioning
1. **Wildcard Subdomain DNS:**
   - Ensure `*.cambusconnect.in` routes cleanly to your production deployment host (e.g., Vercel wildcard domain or reverse proxy) with valid HTTPS certificates.
   - Local testing fallback supported automatically: `<slug>.localhost` or `?tenant=<slug>`.
2. **Provision Trial College in Owner Portal:**
   - Sign in as the **Platform Owner** on `https://cambusconnect.in/owner`.
   - Click **Provision Campus / Create Tenant**:
     - Enter **Institution Name** (e.g., *Demo Institute of Technology*).
     - Set **Tenant Slug** (e.g., `demo-pilot` -> becomes `demo-pilot.cambusconnect.in`).
     - Select **Pilot / Standard Plan** and enter the **Transport Admin Email & Initial Password**.
   - Confirm `/api/owner-provision-admin` creates `/tenants/{slug}` and `/users/{email}` (`role: admin`) with zero errors.

---

## Phase 3: Android APK Preparation (Driver & Student Mobile App)
1. **Sync Latest Web Bundle into Android Assets** (`cambus_connect_app` workspace):
   - Build `mobile-web/` production assets cleanly into `app/src/main/assets/` so the Android WebView serves the exact mobile-responsive UI in sync with web (`LocationForegroundService.kt` + `MainActivity.kt`).
2. **Build & Sign Pilot APK:**
   - Build release/pilot APK via Android Studio or Gradle (`assembleRelease` / `assembleDebug` for controlled local pilot sideloading) inside `cambus_connect_app`.
3. **Phone Permission Check on Driver Pilot Devices:**
   - Install APK on the 2–5 pilot driver Android phones.
   - Grant **Location ("Allow all the time" / Foreground Location)** and **Camera** permissions.
   - Disable aggressive manufacturer battery optimization (Xiaomi/Realme/Vivo) for Cambus Connect so `LocationForegroundService` WakeLock runs uninterrupted when locked.

---

## Phase 4: Transport Admin Onboarding Dry-Run (Day Before Campus Visit)
1. Open `https://<slug>.cambusconnect.in/login` -> sign in as **Admin**.
2. **Create Routes & Stops:** Add the 2–5 trial bus routes (`Bus #12`, etc.) with ordered morning/afternoon stops and target arrival times.
3. **Upload Pilot Student CSV:** Navigate to **Students -> Import CSV** and test upload with `showcase/sample_pilot_students.csv` (or college-supplied pilot roster).
   - Required CSV schema headers:
     `name,email,collegeId,phone,parentPhone,busRoute,pickupStop,assignedBusNumber,passValidity,status`
4. **Create Pilot Driver Account(s):** Assign Primary Driver (and optional Secondary Conductor) to the trial bus number.
5. **5-Minute End-to-End Dry Run:**
   - Log in on Driver phone -> tap **Start GPS Broadcast** -> verify live bus icon moves on Admin Dashboard and Student Track tab.
   - Scan Student's **15s QR Pass** with Driver Camera -> confirm `+1 Headcount` update and check immediate second scan triggers **Anti-Passback Cooldown** alert.
   - Verify no stale/demo passwords exist in the production tenant before handing credentials to the Transport Officer.
