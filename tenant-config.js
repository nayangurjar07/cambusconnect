// tenant-config.js
// Dynamic multi-tenant resolver without hardcoded university credentials

export function getSubdomain() {
  const host = window.location.hostname.toLowerCase();
  const parts = host.split('.');
  const configuredRoot = 'cambusconnect.in';

  if (host.endsWith(`.${configuredRoot}`) && parts[0] && !['www', 'app', 'portal', 'api'].includes(parts[0])) {
    return parts[0];
  }
  if (host.endsWith('.localhost') && parts[0]) {
    return parts[0];
  }
  return 'default';
}

const env =
  typeof import.meta !== 'undefined' && import.meta.env
    ? import.meta.env
    : typeof window !== 'undefined' && window.__CAMBUS_CONFIG__
    ? window.__CAMBUS_CONFIG__
    : {};

const defaultFirebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || (typeof window !== 'undefined' && window.FIREBASE_API_KEY) || '',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: env.VITE_FIREBASE_PROJECT_ID || '',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: env.VITE_FIREBASE_APP_ID || '',
  measurementId: env.VITE_FIREBASE_MEASUREMENT_ID || '',
  databaseURL: env.VITE_FIREBASE_DATABASE_URL || ''
};

export const tenantConfigs = {
  default: {
    firebaseConfig: defaultFirebaseConfig,
    emailDomains: [],
    branding: {
      name: 'Cambus Connect',
      shortName: 'Cambus',
      logoUrl: '/favicon.svg',
      colors: {
        primary: '#2563eb',
        secondary: '#ffffff',
        background: '#f8fafc',
        text: '#0f172a'
      }
    }
  }
};
