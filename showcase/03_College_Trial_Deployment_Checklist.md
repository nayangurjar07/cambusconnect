# College Trial Deployment & Pre-Demo Checklist

Follow this strict production checklist when launching a college tenant (`<college>.cambusconnect.in` or custom domain).

---

## Phase 1: Required 4-Step Security & Cloud Rollout Sequence
To prevent claim mismatches or temporary lockouts, deploy updates in this exact order:

1. **Configure Vercel Environment Variables** (`production` & `preview`, incl. `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `DEFAULT_TENANT_ID`, `OWNER_FIREBASE_PROJECT_ID`) so zero-SDK [`api/sync-claims.js`](file:///c:/Users/07nay/Desktop/crazy/cambus%20saas%20web%20dev%20webiste/api/sync-claims.js) automatically syncs Custom Claims (`{ role, tenantId, assignedBusId, revoked }`) on every login.
2. *(Optional if deploying Cloud Functions)* **Deploy Firebase Cloud Functions:**
   ```powershell
   firebase deploy --only functions
   ```
   **Backfill Existing Accounts' Custom Claims:**
   ```powershell
   node scripts/backfill-claims.js
   ```
3. **Build, Verify & Deploy Frontend + Vercel Serverless APIs:**
   ```powershell
   npm run build
   node scripts/verify-hardening.mjs
   ```
   Confirm `vite build` passes cleanly (`181.56 kB` / `46.81 kB` gzip entry chunk, `sourcemap: false`), all `12/12` checks in [verify-hardening.mjs](file:///c:/Users/07nay/Desktop/crazy/cambus%20saas%20web%20dev%20webiste/scripts/verify-hardening.mjs) pass, then deploy to Vercel (`vercel --prod`).
4. **Deploy Hardened Campus Rules & Publish Owner Control-Plane Rules:**
   ```powershell
   firebase deploy --only firestore:rules,firestore:indexes,database
   ```
   Publish [`owner-firestore.rules`](file:///c:/Users/07nay/Desktop/crazy/cambus%20saas%20web%20dev%20webiste/owner-firestore.rules) on the separate Owner Firebase (`cambus-owner-114af`) in Firebase Console.

---

## Phase 2: Environment Variables & Dynamic CORS
Verify Vercel & local `.env` contain:
- **Firebase & Claims Sync Env (`VITE_FIREBASE_*`, `VITE_OWNER_FIREBASE_*`, `OWNER_FIREBASE_PROJECT_ID`, `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`)**
- **Tenant Defaults:** `DEFAULT_TENANT_ID`, `VITE_DEFAULT_TENANT_ID` (zero hardcoded `'iist'` slugs in code), `VITE_ROOT_DOMAINS`, `ALLOWED_ORIGINS`
- **Maps & Encryption:** `ENCRYPTION_KEY` (32+ chars), `VITE_DEFAULT_MAP_PROVIDER` (`leaflet` for `$0` OSM tiles or `google` when `GOOGLE_MAPS_API_KEY` / `VITE_GOOGLE_MAPS_API_KEY` is active)
- Custom campus domains (`transit.college.edu`) added in the Owner Portal activate dynamically in `api/_security.js` within `5 minutes` with no redeploy needed.

---

## Phase 3: Subdomain DNS & Tenant Provisioning
1. Route `*.cambusconnect.in` (and optional institutional CNAME custom domains) to Vercel HTTPS.
2. Sign in to `https://cambusconnect.in/owner/login` as **Platform Owner** → **Tenants** → **Provision New Institute**:
   - Set **Slug**, **Official Email Domains**, optional **Brand Color** (Owner-only), and dedicated/shared Firebase configuration.
   - Provision initial Campus Admin account cleanly.

---

## Phase 4: Transport Admin Onboarding Dry-Run
1. Open `https://<slug>.cambusconnect.in/login` (always rendered in fixed Enterprise Transit Blue) → sign in as **Admin**.
2. Review **Settings → Fleet & Policy** (`Map Provider`: Leaflet OpenStreetMap `$0` or Google Maps, `Map Center` & `Zoom` — saving automatically bumps RTDB `meta/configVersion`).
3. Create **Routes & Stops** and **Buses**, assigning Primary/Secondary crew in **Staff**.
4. Import `showcase/sample_pilot_students.csv` under **Students → Import CSV** (`name,email,collegeId,phone,parentPhone,busRoute,pickupStop,assignedBusNumber,passValidity,status`).
5. Run the 5-minute Driver GPS → Student Live Map → QR Scanner dry run cleanly.
