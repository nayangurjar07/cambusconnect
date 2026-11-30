// firebase-config.js
// Runtime configuration reader with zero hardcoded credentials
const env =
  typeof import.meta !== 'undefined' && import.meta.env
    ? import.meta.env
    : window.__CAMBUS_CONFIG__ || {};

const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || window.FIREBASE_API_KEY || '',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: env.VITE_FIREBASE_PROJECT_ID || '',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: env.VITE_FIREBASE_APP_ID || '',
  measurementId: env.VITE_FIREBASE_MEASUREMENT_ID || ''
};

window.CAMBUS_CONFIG = {
  defaultDomain: env.VITE_DEFAULT_TENANT_DOMAIN || '',
  supportPhone: env.VITE_SUPPORT_PHONE || '',
  supportEmail: env.VITE_SUPPORT_EMAIL || ''
};

window.escapeHtml = function (str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

try {
  if (typeof firebase !== 'undefined' && firebaseConfig.apiKey && firebaseConfig.projectId) {
    const app = !firebase.apps.length ? firebase.initializeApp(firebaseConfig) : firebase.app();
    window.auth = firebase.auth(app);
    window.db = firebase.firestore(app);

    window.getSecondaryAuth = function () {
      const existing = firebase.apps.find((a) => a.name === 'SecondaryAdminAuth');
      const secApp = existing || firebase.initializeApp(firebaseConfig, 'SecondaryAdminAuth');
      return firebase.auth(secApp);
    };

    window.db.enablePersistence({ synchronizeTabs: true }).catch(() => {});
  }
} catch (error) {
  console.error('Firebase initialization error:', error);
}
