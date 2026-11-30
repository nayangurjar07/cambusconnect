// Automated E2E verification script (uses env variables; zero hardcoded credentials)
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  addDoc,
  getDocs,
  query,
  where,
  deleteDoc,
  serverTimestamp
} from 'firebase/firestore';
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
  appId: env.VITE_FIREBASE_APP_ID,
  measurementId: env.VITE_FIREBASE_MEASUREMENT_ID,
  databaseURL: env.VITE_FIREBASE_DATABASE_URL
};

if (!firebaseConfig.apiKey || !firebaseConfig.projectId) {
  console.error('Missing Firebase environment configuration.');
  process.exit(1);
}

const TEST_EMAIL = env.E2E_STUDENT_EMAIL || '';
const TEST_PASSWORD = env.E2E_STUDENT_PASSWORD || '';
if (!TEST_EMAIL || !TEST_PASSWORD) {
  console.error('Set E2E_STUDENT_EMAIL and E2E_STUDENT_PASSWORD in environment before running E2E check.');
  process.exit(1);
}

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

async function runVerification() {
  console.log('=== STARTING CAMBUS E2E VERIFICATION ===');
  const results = {};

  try {
    await signInWithEmailAndPassword(auth, TEST_EMAIL, TEST_PASSWORD);
    results.studentAuth = true;
  } catch (err) {
    console.error('Student Auth Failed:', err.message);
    results.studentAuth = false;
  }

  try {
    const userDoc = await getDoc(doc(db, 'users', TEST_EMAIL.toLowerCase()));
    results.studentProfile = userDoc.exists();
  } catch {
    results.studentProfile = false;
  }

  try {
    const q = query(collection(db, 'trips'), where('studentId', '==', TEST_EMAIL.toLowerCase()));
    await getDocs(q);
    results.tripsQuery = true;
  } catch {
    results.tripsQuery = false;
  }

  let createdLostDocId = null;
  try {
    const lostDoc = await addDoc(collection(db, 'lost-items'), {
      title: 'Automated Verification Item',
      itemName: 'Automated Verification Item',
      description: 'E2E verification check',
      locationType: 'BUS',
      location: 'Verification Bus',
      dateLost: new Date().toISOString().split('T')[0],
      status: 'Lost',
      userId: auth.currentUser?.uid || '',
      userEmail: auth.currentUser?.email || TEST_EMAIL,
      createdAt: serverTimestamp()
    });
    createdLostDocId = lostDoc.id;
    results.lostAndFound = true;
  } catch {
    results.lostAndFound = false;
  }

  if (createdLostDocId) {
    await deleteDoc(doc(db, 'lost-items', createdLostDocId)).catch(() => {});
  }

  try {
    await getDocs(collection(db, 'buses'));
    results.fleetAccess = true;
  } catch {
    results.fleetAccess = false;
  }

  console.table(results);
  const allPassed = Object.values(results).every((v) => v === true);
  process.exit(allPassed ? 0 : 1);
}

runVerification();
