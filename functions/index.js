const functions = require("firebase-functions");
const admin = require("firebase-admin");
const crypto = require("crypto");

admin.initializeApp();

// Environment-sourced HMAC Secret (Sourced via environment variable or GCP Secret Manager)
const SECRET_KEY = process.env.QR_PASS_HMAC_SECRET || process.env.ENCRYPTION_KEY;

exports.generateSecureQrPass = functions.https.onCall(async (data, context) => {
  // 1. Verify user is authenticated
  if (!context.auth) {
    throw new functions.https.HttpsError(
      "unauthenticated",
      "User must be authenticated to generate a pass."
    );
  }

  const rawEmail = context.auth.token.email;
  const email = rawEmail ? String(rawEmail).toLowerCase().trim() : "";

  if (!email) {
    throw new functions.https.HttpsError(
      "unauthenticated",
      "User token must contain an email address."
    );
  }

  // 2. Fetch student details from Firestore
  const db = admin.firestore();

  const userDoc = await db.collection("users").doc(email).get();
  if (!userDoc.exists) {
    throw new functions.https.HttpsError(
      "not-found",
      "Student record not found."
    );
  }

  const userData = userDoc.data();
  const role = String(userData.role || "").toLowerCase();
  if (role === "revoked" || userData.status === "Terminated" || userData.status === "Suspended") {
    throw new functions.https.HttpsError(
      "permission-denied",
      "Account access has been revoked or suspended."
    );
  }
  if (role !== "student") {
    throw new functions.https.HttpsError(
      "permission-denied",
      "Only active students can generate a pass."
    );
  }

  const tenantId = String(userData.tenantId || "default").toLowerCase().trim();
  const studentRef =
    tenantId && tenantId !== "default"
      ? db.collection("tenants").doc(tenantId).collection("students").doc(email)
      : db.collection("students").doc(email);
  const studentDoc = await studentRef.get();
  const studentData = studentDoc.exists ? studentDoc.data() : {};

  const studentName = userData.name || studentData.name || "Unknown";
  const routeName = studentData.assignedRoute || studentData.busRoute || userData.assignedRoute || "Unassigned";
  const studentId = studentData.studentId || studentData.collegeId || userData.studentId || email;

  // 3. Generate Time-Windowed Payload
  const currentWindow = Math.floor(Date.now() / 30000);

  const payloadMap = {
    studentId,
    studentName,
    routeName,
    tenantId,
    window: currentWindow,
  };

  const payloadJson = JSON.stringify(payloadMap);
  const payloadB64 = Buffer.from(payloadJson, "utf8").toString("base64");

  // 4. Generate HMAC SHA-256 using server secret
  if (!SECRET_KEY) {
    throw new functions.https.HttpsError(
      "failed-precondition",
      "Server configuration error: QR signing secret not initialized."
    );
  }
  const hmac = crypto.createHmac("sha256", SECRET_KEY);
  hmac.update(payloadB64);
  const digest = hmac.digest("hex");

  // 5. Return signed token
  return {
    token: `${payloadB64}.${digest}`,
  };
});

// =========================================================================
// CUSTOM CLAIMS SYNCHRONIZATION (Role, Tenant & Assigned Bus Claims)
// =========================================================================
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

async function resolveAssignedBusId(db, record, email, tenantId) {
  if (record?.assignedBusId && String(record.assignedBusId).trim()) {
    return String(record.assignedBusId).trim();
  }

  const busNum = String(
    record?.assignedBus || record?.assignedBusNumber || record?.busNumber || ""
  ).trim();

  const candidateCols =
    tenantId && tenantId !== "default"
      ? [
          db.collection("tenants").doc(tenantId).collection("buses"),
          db.collection("buses"),
        ]
      : [db.collection("buses")];

  for (const busesCol of candidateCols) {
    if (busNum) {
      try {
        const snap = await busesCol.where("number", "==", busNum).limit(1).get();
        if (!snap.empty) return snap.docs[0].id;
      } catch (_) {
        // continue fallback lookups
      }
    }

    const role = String(record?.role || "").toLowerCase().trim();
    if (email && (role === "driver" || role === "conductor")) {
      const arrayField = role === "driver" ? "driverEmails" : "conductorEmails";
      const singleField = role === "driver" ? "driverEmail" : "conductorEmail";
      try {
        const arrSnap = await busesCol.where(arrayField, "array-contains", email).limit(1).get();
        if (!arrSnap.empty) return arrSnap.docs[0].id;
        const singleSnap = await busesCol.where(singleField, "==", email).limit(1).get();
        if (!singleSnap.empty) return singleSnap.docs[0].id;
      } catch (_) {
        // ignore missing index/read issue
      }
    }
  }

  return null;
}

async function syncClaimsForEmail(rawEmail, fallbackTenant = "default") {
  const email = String(rawEmail || "").toLowerCase().trim();
  if (!email) return;

  const db = admin.firestore();
  const [userSnap, rootStudentSnap] = await Promise.all([
    db.collection("users").doc(email).get(),
    db.collection("students").doc(email).get(),
  ]);

  let tenantStudentData = null;
  const resolvedFallbackTenant = cleanSlug(fallbackTenant, "default");
  if (resolvedFallbackTenant !== "default") {
    const tSnap = await db
      .collection("tenants")
      .doc(resolvedFallbackTenant)
      .collection("students")
      .doc(email)
      .get();
    if (tSnap.exists) tenantStudentData = tSnap.data();
  }

  const userData = userSnap.exists ? userSnap.data() : null;
  const studentData = rootStudentSnap.exists ? rootStudentSnap.data() : tenantStudentData;
  const primaryRecord = userData || studentData;

  let authUser;
  try {
    authUser = await admin.auth().getUserByEmail(email);
  } catch (err) {
    if (err.code === "auth/user-not-found") {
      return;
    }
    throw err;
  }

  if (!primaryRecord) {
    await admin.auth().setCustomUserClaims(authUser.uid, {
      role: "revoked",
      tenantId: resolvedFallbackTenant,
      assignedBusId: null,
      revoked: true,
    });
    return;
  }

  const mergedRecord = {
    ...(studentData || {}),
    ...(userData || {}),
  };

  const rawRole = String(mergedRecord.role || (studentData ? "student" : ""))
    .toLowerCase()
    .trim();
  const normalizedRole = ALLOWED_CLAIM_ROLES.has(rawRole) ? rawRole : "student";
  const status = String(mergedRecord.status || "Active").trim();
  const revoked =
    normalizedRole === "revoked" ||
    status === "Terminated" ||
    status === "Suspended";
  const tenantId = cleanSlug(mergedRecord.tenantId, resolvedFallbackTenant);
  const assignedBusId = await resolveAssignedBusId(db, mergedRecord, email, tenantId);

  const nextClaims = {
    role: normalizedRole,
    tenantId,
    assignedBusId: assignedBusId || null,
    revoked,
  };

  const prev = authUser.customClaims || {};
  if (
    prev.role === nextClaims.role &&
    prev.tenantId === nextClaims.tenantId &&
    (prev.assignedBusId || null) === nextClaims.assignedBusId &&
    Boolean(prev.revoked) === nextClaims.revoked
  ) {
    return;
  }

  await admin.auth().setCustomUserClaims(authUser.uid, nextClaims);
}

exports.syncUserClaimsOnUserWrite = functions.firestore
  .document("users/{email}")
  .onWrite(async (_change, context) => {
    await syncClaimsForEmail(context.params.email, "default");
  });

exports.syncUserClaimsOnStudentWrite = functions.firestore
  .document("students/{email}")
  .onWrite(async (_change, context) => {
    await syncClaimsForEmail(context.params.email, "default");
  });

exports.syncUserClaimsOnTenantStudentWrite = functions.firestore
  .document("tenants/{tenantId}/students/{email}")
  .onWrite(async (_change, context) => {
    await syncClaimsForEmail(context.params.email, context.params.tenantId);
  });
