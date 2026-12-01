/**
 * remove-owner-from-iist.mjs
 * Removes owner@gmail.com (or TARGET_OWNER_EMAIL) from the IIST campus Firebase:
 *  - Deletes /users/{email} from IIST Firestore (when signed in as an IIST admin/owner)
 *  - Deletes the Firebase Auth user if OWNER_PASSWORD is provided for that email
 *
 * Usage:
 *   set TARGET_OWNER_EMAIL=owner@gmail.com
 *   set OWNER_PASSWORD=<current-password>
 *   node scripts/remove-owner-from-iist.mjs
 */
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword, deleteUser } from 'firebase/auth';
import { getFirestore, doc, deleteDoc, getDoc } from 'firebase/firestore';
import fs from 'fs';
import path from 'path';

function loadEnvVars() {
  const env = { ...process.env };
  try {
    const envFile = fs.readFileSync(path.resolve('.env'), 'utf8');
    envFile.split(/\r?\n/).forEach((line) => {
      const match = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
      if (match && !env[match[1]]) {
        env[match[1]] = match[2].replace(/^['"]|['"]$/g, '').trim();
      }
    });
  } catch {
    // ignore missing .env
  }
  return env;
}

const env = loadEnvVars();
const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || env.FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID
};

if (!firebaseConfig.apiKey || !firebaseConfig.projectId) {
  console.error('Missing IIST Firebase environment configuration in .env.');
  process.exit(1);
}

const targetEmail = (env.TARGET_OWNER_EMAIL || 'owner@gmail.com').toLowerCase().trim();
const ownerPassword = env.OWNER_PASSWORD || '';
const adminEmail = (env.IIST_ADMIN_EMAIL || targetEmail).toLowerCase().trim();
const adminPassword = env.IIST_ADMIN_PASSWORD || ownerPassword;

if (!adminPassword) {
  console.error('Provide OWNER_PASSWORD (or IIST_ADMIN_EMAIL + IIST_ADMIN_PASSWORD) to authenticate and remove the record.');
  process.exit(1);
}

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

async function run() {
  const cred = await signInWithEmailAndPassword(auth, adminEmail, adminPassword);
  console.log(`Signed in to IIST Firebase (${firebaseConfig.projectId}) as ${cred.user.email}`);

  const userRef = doc(db, 'users', targetEmail);
  const snap = await getDoc(userRef);
  if (snap.exists()) {
    await deleteDoc(userRef);
    console.log(`Deleted Firestore document: /users/${targetEmail}`);
  } else {
    console.log(`Firestore document /users/${targetEmail} does not exist (already clean).`);
  }

  if (cred.user.email?.toLowerCase() === targetEmail) {
    await deleteUser(cred.user);
    console.log(`Deleted Firebase Auth user: ${targetEmail}`);
  } else {
    console.log(`Note: To also delete ${targetEmail} from Firebase Auth, sign in with OWNER_PASSWORD or delete it in Firebase Console -> Authentication.`);
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Cleanup failed:', err.message);
    process.exit(1);
  });
