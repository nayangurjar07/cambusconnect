/**
 * cleanup-seeded-students.mjs
 * Removes seeded/demo records from Firestore using operator environment variables.
 * Never stores credentials or project identifiers in source control.
 */
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, collection, getDocs, deleteDoc, doc } from 'firebase/firestore';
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
    // ignore missing local .env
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
  console.error('Missing Firebase environment configuration in .env or process.env.');
  process.exit(1);
}

const ADMIN_EMAIL = env.CLEANUP_ADMIN_EMAIL || '';
const ADMIN_PASSWORD = env.CLEANUP_ADMIN_PASSWORD || '';
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
  console.error('Set CLEANUP_ADMIN_EMAIL and CLEANUP_ADMIN_PASSWORD environment variables before running cleanup.');
  process.exit(1);
}

const SAFE_EMAILS = new Set(
  (env.CLEANUP_SAFE_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
);

function isSeededStudent(snap) {
  const data = snap.data();
  const email = (data.email || snap.id || '').toLowerCase();
  if (SAFE_EMAILS.has(email)) return false;
  return email.endsWith('@example.edu') || Boolean(data.isSeededDemo);
}

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

async function run() {
  await signInWithEmailAndPassword(auth, ADMIN_EMAIL, ADMIN_PASSWORD);
  let totalDeleted = 0;

  const studentsSnap = await getDocs(collection(db, 'students'));
  for (const d of studentsSnap.docs) {
    if (isSeededStudent(d)) {
      await deleteDoc(doc(db, 'students', d.id));
      totalDeleted++;
    }
  }

  const usersSnap = await getDocs(collection(db, 'users'));
  for (const d of usersSnap.docs) {
    const data = d.data();
    if (data.role === 'student' && isSeededStudent(d)) {
      await deleteDoc(doc(db, 'users', d.id));
      totalDeleted++;
    }
  }

  console.log(`Cleanup completed. Removed ${totalDeleted} seeded records.`);
  process.exit(0);
}

run().catch((err) => {
  console.error('Cleanup error:', err.message);
  process.exit(1);
});
