/**
 * scripts/backfill-claims.js
 * One-time Firebase Auth Custom Claims backfill for existing CambusConnect users & students.
 * Sets: { role, tenantId, assignedBusId, revoked } on every matching Firebase Auth account.
 *
 * Usage:
 *   set GOOGLE_APPLICATION_CREDENTIALS=path\to\serviceAccountKey.json
 *   node scripts/backfill-claims.js [--dry-run]
 */
const path = require("path");
const fs = require("fs");

let admin;
try {
  admin = require("firebase-admin");
} catch {
  admin = require(path.join(__dirname, "../functions/node_modules/firebase-admin"));
}

function loadEnvFallback() {
  try {
    const envRaw = fs.readFileSync(path.resolve(__dirname, "../.env"), "utf8");
    for (const line of envRaw.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) {
        process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "").trim();
      }
    }
  } catch {
    // ignore missing .env
  }
}

loadEnvFallback();

const DRY_RUN = process.argv.includes("--dry-run");
const ALLOWED_CLAIM_ROLES = new Set([
  "student",
  "driver",
  "conductor",
  "admin",
  "staff",
  "owner",
  "superadmin",
  "revoked",
]);

function cleanSlug(raw, fallback = "default") {
  const v = String(raw || "").toLowerCase().trim();
  if (!v) return fallback;
  return /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/.test(v) ? v : fallback;
}

function initAdmin() {
  if (admin.apps.length > 0) return;
  const serviceAccountPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || process.env.GOOGLE_APPLICATION_CREDENTIALS;
  const projectId = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID;
  const options = {};
  if (projectId) options.projectId = projectId;

  if (serviceAccountPath && fs.existsSync(serviceAccountPath)) {
    const sa = JSON.parse(fs.readFileSync(serviceAccountPath, "utf8"));
    options.credential = admin.credential.cert(sa);
  } else {
    options.credential = admin.credential.applicationDefault();
  }
  admin.initializeApp(options);
}

async function buildBusIndex(db) {
  const busByTenantAndNumber = new Map();
  const busByCrewEmail = new Map();

  const registerBus = (tenantId, docSnap) => {
    const data = docSnap.data() || {};
    const num = String(data.number || "").trim().toLowerCase();
    if (num) {
      busByTenantAndNumber.set(`${tenantId}::${num}`, docSnap.id);
      if (!busByTenantAndNumber.has(`default::${num}`)) {
        busByTenantAndNumber.set(`default::${num}`, docSnap.id);
      }
    }

    const crewEmails = [
      data.driverEmail,
      data.conductorEmail,
      data.primaryDriver?.email,
      data.secondaryDriver?.email,
      data.primaryConductor?.email,
      data.secondaryConductor?.email,
      ...(Array.isArray(data.driverEmails) ? data.driverEmails : []),
      ...(Array.isArray(data.conductorEmails) ? data.conductorEmails : []),
    ];
    for (const rawEmail of crewEmails) {
      const em = String(rawEmail || "").toLowerCase().trim();
      if (em) {
        busByCrewEmail.set(`${tenantId}::${em}`, docSnap.id);
        if (!busByCrewEmail.has(`default::${em}`)) {
          busByCrewEmail.set(`default::${em}`, docSnap.id);
        }
      }
    }
  };

  const rootBuses = await db.collection("buses").get();
  rootBuses.forEach((docSnap) => registerBus("default", docSnap));

  const tenantsSnap = await db.collection("tenants").get();
  for (const tenantDoc of tenantsSnap.docs) {
    const tBuses = await tenantDoc.ref.collection("buses").get();
    tBuses.forEach((docSnap) => registerBus(cleanSlug(tenantDoc.id), docSnap));
  }

  return { busByTenantAndNumber, busByCrewEmail };
}

async function run() {
  initAdmin();
  const db = admin.firestore();
  const auth = admin.auth();
  const { busByTenantAndNumber, busByCrewEmail } = await buildBusIndex(db);

  const recordsByEmail = new Map();
  const mergeRecord = (email, data, fallbackTenant = "default", isUserDoc = false) => {
    const cleanEmail = String(email || "").toLowerCase().trim();
    if (!cleanEmail || !cleanEmail.includes("@")) return;
    const prev = recordsByEmail.get(cleanEmail) || {};
    recordsByEmail.set(
      cleanEmail,
      isUserDoc
        ? { ...prev, ...data, fallbackTenant }
        : { ...data, ...prev, fallbackTenant: prev.fallbackTenant || fallbackTenant }
    );
  };

  const studentsSnap = await db.collection("students").get();
  studentsSnap.forEach((d) => mergeRecord(d.id, d.data(), "default", false));

  const tenantsSnap = await db.collection("tenants").get();
  for (const tDoc of tenantsSnap.docs) {
    const tStudents = await tDoc.ref.collection("students").get();
    tStudents.forEach((d) => mergeRecord(d.id, d.data(), tDoc.id, false));
  }

  const usersSnap = await db.collection("users").get();
  usersSnap.forEach((d) => mergeRecord(d.id, d.data(), "default", true));

  const stats = { total: recordsByEmail.size, updated: 0, unchanged: 0, missingAuth: 0, errors: 0 };

  const primaryDefaultTenant = cleanSlug(
    process.env.DEFAULT_TENANT_ID || process.env.VITE_DEFAULT_TENANT_ID,
    "default"
  );

  for (const [email, rec] of recordsByEmail.entries()) {
    const rawRole = String(rec.role || "student").toLowerCase().trim();
    const role = ALLOWED_CLAIM_ROLES.has(rawRole) ? rawRole : "student";
    const status = String(rec.status || "Active").trim();
    const revoked = role === "revoked" || status === "Terminated" || status === "Suspended";
    const explicitTenant = cleanSlug(rec.tenantId, "default");
    const fallbackTenant = cleanSlug(rec.fallbackTenant, "default");
    const tenantId =
      explicitTenant !== "default"
        ? explicitTenant
        : (fallbackTenant !== "default" ? fallbackTenant : primaryDefaultTenant);

    const busNum = String(rec.assignedBus || rec.assignedBusNumber || rec.busNumber || "")
      .trim()
      .toLowerCase();

    let assignedBusId = rec.assignedBusId ? String(rec.assignedBusId).trim() : null;
    if (!assignedBusId && busNum) {
      assignedBusId =
        busByTenantAndNumber.get(`${tenantId}::${busNum}`) ||
        busByTenantAndNumber.get(`default::${busNum}`) ||
        null;
    }
    if (!assignedBusId && (role === "driver" || role === "conductor")) {
      assignedBusId =
        busByCrewEmail.get(`${tenantId}::${email}`) ||
        busByCrewEmail.get(`default::${email}`) ||
        null;
    }

    const nextClaims = { role, tenantId, assignedBusId: assignedBusId || null, revoked };

    try {
      const authUser = await auth.getUserByEmail(email);
      const prev = authUser.customClaims || {};
      const same =
        prev.role === nextClaims.role &&
        prev.tenantId === nextClaims.tenantId &&
        (prev.assignedBusId || null) === nextClaims.assignedBusId &&
        Boolean(prev.revoked) === nextClaims.revoked;

      if (same) {
        stats.unchanged += 1;
        continue;
      }

      if (DRY_RUN) {
        console.log(`[DRY-RUN] ${email} ->`, nextClaims);
      } else {
        await auth.setCustomUserClaims(authUser.uid, nextClaims);
      }
      stats.updated += 1;
    } catch (err) {
      if (err.code === "auth/user-not-found") {
        stats.missingAuth += 1;
      } else {
        stats.errors += 1;
        console.error(`[ERROR] ${email}:`, err.message);
      }
    }
  }

  console.log(`Claims backfill complete${DRY_RUN ? " (DRY RUN)" : ""}:`, stats);
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Backfill failed:", err);
    process.exit(1);
  });
