# 11 — Pitch Deck Outline
# Cambus Connect Enterprise

**Format:** 12–13 Slide Widescreen Institutional & Investor Pitch Deck

---

## Slide 1 — Cover
- **Title:** Cambus Connect Enterprise
- **Subtitle:** Zero-CapEx Multi-Tenant Campus Transit OS — Launch in 48 Hours
- **Highlights:** Cryptographic Rotating QR Pass • Direct RTDB Live Tracking (`0` HTTP Polls) • `<$3/mo` Marginal Infra Cost • India Cloud Residency

## Slide 2 — The Campus Transport Problem
- **Fee Leakage:** Paper passes and forwarded WhatsApp screenshots allow unverified boarding.
- **Morning Call Floods:** Students lack live bus locations or nearest-stop ETAs.
- **Hardware & Cloud Cost Traps:** Legacy trackers charge `₹5,000–₹8,000`/bus hardware + `~$270/month` in uncached map/polling cloud fees.

## Slide 3 — Complete 4-Portal SaaS Ecosystem & Zero-Polling SOS
- **Student Portal (`/student/*`):** Fixed Enterprise Transit Blue (`#1E40AF`/`#2563EB`), immediate live map + telemetry bar, rotating QR pass, 2s press-and-hold **Emergency SOS**, Lost & Found, Helpdesk.
- **Driver & Conductor Console (`/driver/*`):** Background GPS + priority failover (`Primary`/`Secondary`), sub-second camera QR scanner, atomic headcount, 2s **Emergency SOS** + 1-tap alerts.
- **Admin Fleet Console (`/admin/*`):** Emerald Heights-style `List`/`Grid` console with KPI cards, Haversine nearest-stop tracking, bulk CSV import, on-demand map modals, and always-on background-active **Admin SOS Alert Banner** (`Web Audio` chime + View on Map + Resolve).
- **Platform Owner Control Plane (`/owner/*`):** Lazy-isolated portal on `cambus-owner-114af` (`owner-firestore.rules`) managing tenant subdomains, custom domains, `switchTenant()` project wiring & optional brand accents.

## Slide 4 — Anti-Fraud Cryptographic QR Boarding Pass
- Dynamic SHA-256 TOTP QR pass (`crypto.js` + Cloud Functions sync), 24-hour single-device binding, live student photo match, and configurable per-shift anti-passback lock.

## Slide 5 — Emerald Heights Fleet Console & Student Live Track
- **Admin View:** `Total Buses`, `Moving`, `Stopped / Offline`, and `Last Updated` KPIs; `List`/`Grid` search/filters; `0` map tiles mounted until clicking **Map** or **Full Fleet Map**.
- **Student View:** Immediate live map (`$0` OpenStreetMap Leaflet option or lazy-loaded Google Maps) + telemetry strip (`Status`, `Bus No`, `RTO No`, `Speed`, `Last Updated`, `Nearest Stop`).

## Slide 6 — High-Scale Caching & Real-Time Architecture
- **Direct RTDB (`live_locations` & `active_sos`):** Visibility-aware WebSocket telemetry streams (`0` `/api/bus-location` HTTP polls) + continuous background Admin SOS push with atomic 60s server cooldown.
- **`10-Byte` RTDB `meta/configVersion`:** Instant `localStorage` cache invalidation (`0` Firestore reads unchanged).
- **`React.lazy()` Code Splitting:** Student entry JS shrunk **67%** (`547.17 kB` → **`181.56 kB`** / **`46.81 kB` gzip**); Owner UI & `AdminSosBanner` (`9.15 kB`) completely excluded from student bundles.

## Slide 7 — Zero-Trust Security Architecture & Zero-SDK Claims Sync
- Automatic login/drift Firebase Custom Claims (`role`, `tenantId`, `assignedBusId`, `revoked`) synced via Zero-SDK `api/sync-claims.js` (pure Node `crypto` RS256 OAuth2 + Identity Toolkit REST), paired with Cloud Functions & `backfill-claims.js`.
- Zero-read `firestore.rules`, isolated `owner-firestore.rules` (`cambus-owner-114af`), strict substitute-crew & atomic SOS `database.rules.json`, local RS256 JWT API verification (`0` `accounts:lookup`), dynamic 5-min cached CORS domains, and `12/12` automated checks (`scripts/verify-hardening.mjs`).

## Slide 8 — Market Opportunity & ROI
- `15,000+` Indian colleges operate campus bus fleets; eliminating just 3 unverified riders per bus on a 20-bus fleet (`₹18,000/yr` fee) recovers **`₹10.8L+/yr`** (`30x` Standard SaaS cost).

## Slide 9 — SaaS Pricing & Unit Economics (`>95%` Gross Margin)
- **Tiers:** Starter (`₹12,000/yr`), Standard ★ (`₹36,000/yr`), Enterprise (`₹1,20,000/yr`), White-Label (`₹2,00,000+/yr`).
- **Infra Breakthrough:** Cuts per-college cloud + map cost from **`~$270/month`** to **`$20/month` shared Vercel Pro base + under `$3/month` marginal Firebase cost**, scaling to **10,000–50,000+ concurrent students and 500+ buses**.

## Slide 10 — 48-Hour Rapid Campus Rollout & 30-Day Pilot
- Hours `0–12`: Owner provisions `<slug>.cambusconnect.in` (or custom domain).
- Hours `12–24`: Admin imports Student CSV (`<5 min` for 2,000 students) & assigns routes/crew.
- Hours `24–48`: Live dry run + gate go-live with `<1s` scan target & `0%` fraud tolerance.
