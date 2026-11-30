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
