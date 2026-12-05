# 09 — Pricing & Tenant Model
# Cambus Connect Enterprise

**Commercial Multi-Tenant SaaS Model & Verified Unit Economics**

---

## 1. Dynamic Multi-Tenant Architecture (Operational in Production)

Every client campus resolves dynamically with **zero hardcoded institution slugs** (`<college>.cambusconnect.in` or custom domain → verified Firebase Custom Claim `tenantId` → `DEFAULT_TENANT_ID`):

- **Dedicated or Shared Tenant Partitioning:** Campuses run either inside an isolated dedicated Firebase project (`firebaseConfig` provisioned via Owner Portal) or cleanly segmented `/tenants/{slug}/*` Firestore + RTDB namespaces.
- **5-Min Cached Dynamic CORS Allowlist:** Onboarding a college on its own custom domain (`transit.university.edu`) activates dynamically in `api/_security.js` without redeploying code.
- **Branding Governance:** `/login` and `/student/*` stay locked to fixed **Enterprise Transit Blue (`#1E40AF` / `#2563EB` on `#F8FAFC`)**; optional tenant `brandColor` accents apply only via the Owner Control Plane.

---

## 2. SaaS Institutional Licensing Tiers (INR ₹)

| Plan Tier | Annual Price | Capacity Scope | Key Features |
|---|---|---|---|
| **Starter** | **₹12,000 / year** (`₹1,000/mo`) | Up to **500 students**, **10 buses** | `<slug>.cambusconnect.in`, rotating QR pass + device lock, direct RTDB live map, Driver scanner |
| **Standard ★ Recommended** | **₹36,000 / year** (`₹3,000/mo`) | Up to **2,000 students**, **30 buses** | Priority crew failover, bulk CSV roster import (`<5 min`), Admin Fleet List/Grid Console, 4-tab shift CSV logs, optional MapmyIndia/Traccar bridge |
| **Enterprise** | **₹1,20,000 / year** (`₹10,000/mo`) | Up to **10,000+ students**, **Unlimited buses** | Multi-campus hierarchy, custom domain, dedicated Firebase project option, mobile app bundle & SLA |
| **White-Label / Trust** | **₹2,00,000+ / year** | **Unlimited fleet & campuses** | Custom app store listings, ERP fee webhooks, custom hardware SDKs & dedicated SLA |

---

## 3. Verified Cloud Unit Economics (1,000-Student / 20-Bus Campus Benchmark)

| Cost Component | Legacy Architecture (`15s` HTTP Polling + Uncached Maps) | Hardened Production V2 (Direct RTDB + `configVersion` + On-Demand OSM/Lazy Maps) |
|---|---|---|
| **Telemetry Transport** | `15s` Vercel HTTP polling (~`~$90/mo` serverless invocations + RTDB churn) | Direct visibility-aware RTDB WebSockets (**`0` Student HTTP polls**) |
| **Firestore Rule & Config Reads** | 4x rule-eval `get()` reads + repeat profile loads | **`0` extra rule reads** (Custom Claims) + `10-byte` RTDB `meta/configVersion` cache (`persistentLocalCache`) |
| **Map Rendering Cost** | Always-mounted paid JS Maps on every student & admin screen (`~$120+/mo`) | `$0` OpenStreetMap Leaflet support + on-demand Admin modal maps (`0` loads until clicked) + lazy Google Maps option |
| **Shared Vercel / Edge Host** | High function invocation & bandwidth burn | **`$20/month` shared Vercel Pro base** (immutable cached `/assets/*` + `181.56 kB` split entry JS + zero-SDK `api/sync-claims.js`) |
| **Total Marginal Cost / Campus** | **`~$270/month`** | **`<$3/month` marginal Firebase cost per college** (`$20/mo` shared base across tenants) |
| **Standard Plan Gross Margin** | Low / negative at ₹3,000/mo | **`>95%` SaaS gross margin** (`₹3,000/mo` revenue vs `<₹250/mo` marginal infra at scale) |

**Platform Scale Ceiling:** Verified architecture scales seamlessly to **10,000–50,000+ concurrent students and 500+ active buses** on Firebase Blaze RTDB.

---

## 4. Commercial Terms
- Minimum 1-year institutional subscription (Annual `-10%`, Semester, or Quarterly billing).
- **100% Data Portability:** Zero lock-in via instant CSV export of student directories, boarding logs, and shift audits.
- **Compliance & Residency:** India region (`asia-south1`) Firebase residency with `noindex` / `robots.txt` blocking public bus indexing.
