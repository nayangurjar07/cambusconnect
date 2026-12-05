/**
 * scripts/verify-hardening.mjs
 * Automated security, multi-tenant CORS, RTDB configVersion caching & Leaflet verification harness.
 * Run from repo root: node scripts/verify-hardening.mjs
 */
import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import http from 'http';
import { spawn } from 'child_process';
import { fileURLToPath, pathToFileURL } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE = path.resolve(__dirname, '..');

console.log('=== VERIFYING CAMBUSCONNECT SECURITY, MULTI-TENANCY, RTDB & LEAFLET ===');

// 1. Verify zero hardcoded college slug ('iist') fallbacks in api/ and src/
const scanFiles = [];
function collectCodeFiles(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectCodeFiles(full);
    else if (/\.(js|jsx|mjs)$/.test(entry.name)) scanFiles.push(full);
  }
}
collectCodeFiles(path.join(WORKSPACE, 'api'));
collectCodeFiles(path.join(WORKSPACE, 'src'));
for (const filePath of scanFiles) {
  const content = fs.readFileSync(filePath, 'utf8');
  assert(!/['"]iist['"]/i.test(content), `Hardcoded 'iist' fallback must not exist in ${filePath}`);
  assert(!/AIzaSy[0-9A-Za-z_-]{20,}/.test(content), `Raw Google Maps API key literal must not exist in source file ${filePath}`);
}
console.log('✅ 1. Zero hardcoded college slug fallbacks or raw API keys remain across api/ and src/');

// 2. Verify firestore.rules statically
const fsRules = fs.readFileSync(path.join(WORKSPACE, 'firestore.rules'), 'utf8');
assert(!fsRules.includes('!userExists()'), 'firestore.rules must NOT contain !userExists() auth bypass');
assert(fsRules.includes('request.auth.token.role'), 'firestore.rules must read role from custom claims');
assert(fsRules.includes('request.auth.token.tenantId'), 'firestore.rules must read tenantId from custom claims');
assert(fsRules.includes('request.auth.token.revoked != true'), 'firestore.rules must check revoked != true');
assert(fsRules.includes('function isDriver()'), 'firestore.rules must define isDriver() helper');
console.log('✅ 2. firestore.rules claims & non-existence denial verified');

// 3. Verify database.rules.json (roles, tenant isolation, substitute crew, configVersion)
const rtdbRules = JSON.parse(fs.readFileSync(path.join(WORKSPACE, 'database.rules.json'), 'utf8'));
const liveWriteRule = rtdbRules.rules?.live_locations?.$busId?.['.write'] || '';
const liveReadRule = rtdbRules.rules?.live_locations?.$busId?.['.read'] || '';
const tenantWriteRule = rtdbRules.rules?.tenants?.$tenantId?.live_locations?.$busId?.['.write'] || '';
const tenantReadRule = rtdbRules.rules?.tenants?.$tenantId?.live_locations?.$busId?.['.read'] || '';

assert(liveWriteRule.includes("auth.token.role == 'driver'"), 'database.rules.json must allow driver role writes');
assert(liveWriteRule.includes("auth.token.role == 'conductor'"), 'database.rules.json must allow conductor role writes');
assert(liveWriteRule.includes("auth.token.role == 'admin'"), 'database.rules.json must allow admin role writes');
assert(liveWriteRule.includes("auth.token.tenantId"), 'database.rules.json must enforce tenantId match on crew writes');
assert(!liveWriteRule.includes("auth.token.assignedBusId == $busId"), 'database.rules.json .write must allow same-tenant substitute crew across buses');
assert(!liveWriteRule.includes("'student'"), 'database.rules.json .write must never permit students');
assert(liveReadRule.includes("auth.token.role == 'student' && auth.token.assignedBusId == $busId"), 'database.rules.json .read must scope students to assignedBusId');
assert(!tenantWriteRule.includes("auth.token.assignedBusId == $busId"), 'tenant RTDB .write must allow same-tenant substitute crew');
assert(tenantReadRule.includes("auth.token.role == 'student' && auth.token.assignedBusId == $busId"), 'tenant RTDB .read must scope students to assignedBusId');
assert(rtdbRules.rules?.live_locations?.$busId?.['.validate']?.includes('stoppedAt'), 'database.rules.json must allow stop payloads');
assert(rtdbRules.rules?.meta?.configVersion?.['.read']?.includes('revoked != true'), 'meta/configVersion must allow non-revoked reads');
assert(rtdbRules.rules?.meta?.configVersion?.['.write']?.includes("auth.token.role == 'admin'"), 'meta/configVersion must restrict writes to admin/owner');
assert(rtdbRules.rules?.tenants?.$tenantId?.meta?.configVersion?.['.read']?.includes('auth.token.tenantId == $tenantId'), 'tenant configVersion read must scope by tenant');
assert(rtdbRules.rules?.tenants?.$tenantId?.meta?.configVersion?.['.write']?.includes("auth.token.role == 'admin'"), 'tenant configVersion write must require admin/owner');
console.log('✅ 3. database.rules.json strict claim/tenant/substitute & configVersion rules verified');

// 4. Verify AuthContext.jsx, TenantContext.jsx, TransitMap.jsx & Settings.jsx
const authCtxSrc = fs.readFileSync(path.join(WORKSPACE, 'src', 'contexts', 'AuthContext.jsx'), 'utf8');
assert(authCtxSrc.includes('syncTokenClaimsWithProfile'), 'AuthContext must inspect live profile vs token claims');
assert(authCtxSrc.includes('getIdToken(true)'), 'AuthContext must force-refresh ID token on claim drift');

const tenantCtxSrc = fs.readFileSync(path.join(WORKSPACE, 'src', 'contexts', 'TenantContext.jsx'), 'utf8');
assert(tenantCtxSrc.includes('subscribeToConfigVersion'), 'TenantContext must use RTDB configVersion invalidation');
assert(!tenantCtxSrc.includes('24 * 60 * 60 * 1000'), 'TenantContext must not use fixed 24h TTL expiry');

const transitMapSrc = fs.readFileSync(path.join(WORKSPACE, 'src', 'components', 'TransitMap.jsx'), 'utf8');
assert(transitMapSrc.includes('mapProvider') && transitMapSrc.includes('tileUrl') && transitMapSrc.includes('mapCenter') && transitMapSrc.includes('defaultZoom'), 'TransitMap must read map settings dynamically from TenantContext');
assert(transitMapSrc.includes('resolveMapProvider'), 'TransitMap must resolve provider dynamically via shared resolveMapProvider helper');
assert(transitMapSrc.includes("mapProvider !== 'google'") && transitMapSrc.includes("import('../services/googleMaps')"), 'TransitMap must lazy-import googleMaps ONLY when mapProvider === google');

const gMapsSvcSrc = fs.readFileSync(path.join(WORKSPACE, 'src', 'services', 'googleMaps.js'), 'utf8');
assert(gMapsSvcSrc.includes('/api/maps-config') && gMapsSvcSrc.includes('VITE_GOOGLE_MAPS_API_KEY'), 'googleMaps.js must prefer /api/maps-config and fall back to VITE_GOOGLE_MAPS_API_KEY');

const settingsSrc = fs.readFileSync(path.join(WORKSPACE, 'src', 'pages', 'admin', 'Settings.jsx'), 'utf8');
assert(settingsSrc.includes('mapProvider') && settingsSrc.includes('defaultZoom') && settingsSrc.includes('mapLat'), 'AdminSettings must expose map configuration fields');

// Verify Google Maps default helper + OpenStreetMap fallback tile URL & TransitMap map.remove() cleanup
const cfgCacheSrc = fs.readFileSync(path.join(WORKSPACE, 'src', 'utils', 'configVersionCache.js'), 'utf8');
assert(cfgCacheSrc.includes("? 'leaflet'\n    : 'google'") && cfgCacheSrc.includes('resolveMapProvider'), 'configVersionCache must default to Google Maps via resolveMapProvider');
assert(cfgCacheSrc.includes('https://tile.openstreetmap.org/{z}/{x}/{y}.png'), 'Fallback Leaflet tileUrl must be OpenStreetMap');
assert(transitMapSrc.includes('map.remove()'), 'TransitMap must call map.remove() cleanly on unmount');

// Verify AdminTracking mounts 0 <TransitMap /> instances on load (gated inside mapModalTarget modal)
const adminTrackSrc = fs.readFileSync(path.join(WORKSPACE, 'src', 'pages', 'admin', 'Tracking.jsx'), 'utf8');
assert(adminTrackSrc.includes('{mapModalTarget && (') && adminTrackSrc.includes('<TransitMap'), 'AdminTracking must mount TransitMap strictly inside on-demand mapModalTarget modal');
assert(adminTrackSrc.includes('Full Fleet Map') && adminTrackSrc.includes('Total Buses') && adminTrackSrc.includes('Last Updated'), 'AdminTracking must render Emerald Heights fleet KPIs and Full Fleet Map button');
assert(adminTrackSrc.includes('getNearestRouteStop') && adminTrackSrc.includes('getFleetMotionState'), 'AdminTracking must use shared Haversine nearest-stop and motion state helpers');

// Verify AdminDashboard removes always-mounted map & uses Live Fleet Snapshot + on-demand modal
const adminDashSrc = fs.readFileSync(path.join(WORKSPACE, 'src', 'pages', 'admin', 'Dashboard.jsx'), 'utf8');
assert(adminDashSrc.includes('Live Fleet Snapshot') && adminDashSrc.includes('View All Buses'), 'AdminDashboard must render Live Fleet Snapshot with View All Buses link');
assert(adminDashSrc.includes('{activeMapBus && (') && adminDashSrc.includes('<TransitMap'), 'AdminDashboard must only mount TransitMap inside activeMapBus modal');
assert(adminDashSrc.includes('.slice(0, 5)'), 'AdminDashboard Live Fleet Snapshot must show top 5 buses');

console.log('✅ 4. AuthContext, TenantContext, TransitMap (OSM default), AdminTracking & AdminDashboard verified');

// 5. Verify RTDB configVersion localStorage cache hit vs invalidation (0 reads when unchanged, 1 read on bump)
const { syncVersionedLocalCache } = await import(
  pathToFileURL(path.join(WORKSPACE, 'src', 'utils', 'versionedCacheCore.mjs')).href
);
const memoryStorageMap = new Map();
const mockStorage = {
  getItem: (k) => (memoryStorageMap.has(k) ? memoryStorageMap.get(k) : null),
  setItem: (k, v) => memoryStorageMap.set(k, String(v)),
  removeItem: (k) => memoryStorageMap.delete(k)
};
let firestoreReads = 0;
const fetchMock = async () => {
  firestoreReads += 1;
  return { branding: { name: 'Campus Alpha' }, routesCount: firestoreReads };
};

const r1 = await syncVersionedLocalCache({ storageKey: 'k_alpha', remoteVersion: 1001, fetchFresh: fetchMock, storage: mockStorage });
assert.strictEqual(r1.fromCache, false);
assert.strictEqual(firestoreReads, 1);

const r2 = await syncVersionedLocalCache({ storageKey: 'k_alpha', remoteVersion: 1001, fetchFresh: fetchMock, storage: mockStorage });
assert.strictEqual(r2.fromCache, true);
assert.strictEqual(firestoreReads, 1, 'Unchanged configVersion must cause 0 Firestore reads');

const r3 = await syncVersionedLocalCache({ storageKey: 'k_alpha', remoteVersion: 1002, fetchFresh: fetchMock, storage: mockStorage });
assert.strictEqual(r3.fromCache, false);
assert.strictEqual(firestoreReads, 2, 'Bumped configVersion must trigger exactly 1 fresh Firestore fetch');
console.log('✅ 5. configVersion localStorage cache sync verified (0 reads unchanged, 1 read on bump)');

// 6. Verify built Vite dist/ entry & main tracking bundles contain zero Google Maps URLs
const distDir = path.join(WORKSPACE, 'dist');
const assetsDir = path.join(distDir, 'assets');
let jsAssets = [];
if (fs.existsSync(assetsDir)) {
  jsAssets = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
  assert(jsAssets.length > 0, 'dist/assets must contain built JS bundles');
  const mainAssets = jsAssets.filter((f) => !f.toLowerCase().includes('googlemaps'));
  for (const jsFile of mainAssets) {
    const code = fs.readFileSync(path.join(assetsDir, jsFile), 'utf8');
    assert(!code.includes('maps.googleapis.com'), `${jsFile} must not statically bundle maps.googleapis.com`);
    assert(!code.includes('/api/maps-config'), `${jsFile} must not statically bundle /api/maps-config`);
  }
  console.log('✅ 6. Built Vite main/tracking chunks have 0 static Google Maps loads');
}

// Verify StudentDashboard & StudentTrack sources
const studentDashSrc = fs.readFileSync(path.join(WORKSPACE, 'src', 'pages', 'student', 'Dashboard.jsx'), 'utf8');
assert(!studentDashSrc.includes('pollCachedBusLocation'), 'StudentDashboard must not poll /api/bus-location');
const studentTrackSrc = fs.readFileSync(path.join(WORKSPACE, 'src', 'pages', 'student', 'Track.jsx'), 'utf8');
assert(!studentTrackSrc.includes('pollCachedBusLocation'), 'StudentTrack must not poll /api/bus-location');
assert(studentTrackSrc.includes('subscribeToLiveBusRTDB'), 'StudentTrack must use subscribeToLiveBusRTDB');
assert(studentTrackSrc.includes('subscribeToBus('), 'StudentTrack must use subscribeToBus for assigned bus');
assert(studentTrackSrc.includes('TransitMap') && studentTrackSrc.includes('Nearest Stop'), 'StudentTrack must render TransitMap immediately with live telemetry bar');
console.log('✅ 7. StudentDashboard (0 polls) & StudentTrack (always-visible map + telemetry strip) verified');

// 7. Test api/bus-location.js, api/maps-config.js & dynamic custom CORS domains with RSA-2048 JWTs
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const certLikeKey = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const KID = 'test-key-1';

function signTestJwt(claims = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: KID, typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      iss: 'https://securetoken.google.com/cambus-test-proj',
      aud: 'cambus-test-proj',
      sub: claims.sub || 'uid-1',
      user_id: claims.sub || 'uid-1',
      email: claims.email || 'user@campus.edu',
      email_verified: true,
      iat: nowSec - 10,
      exp: nowSec + 3600,
      ...claims
    })
  ).toString('base64url');
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${payload}`);
  signer.end();
  const sig = signer.sign(privateKey).toString('base64url');
  return `${header}.${payload}.${sig}`;
}

process.env.FIREBASE_PROJECT_ID = 'cambus-test-proj';
process.env.FIREBASE_API_KEY = 'test-firebase-api-key';
process.env.FIREBASE_DATABASE_URL = 'https://cambus-test-rtdb.firebaseio.com';
process.env.OWNER_FIREBASE_PROJECT_ID = 'cambus-owner-test';
process.env.DEFAULT_TENANT_ID = 'alpha-campus';
process.env.NODE_ENV = 'production';
process.env.VERCEL_ENV = 'production';

let outboundCalls = [];
let rtdbStore = {};

globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  outboundCalls.push({ url: u, method: init.method || 'GET', body: init.body });

  if (u.includes('securetoken@system.gserviceaccount.com')) {
    return new Response(JSON.stringify({ [KID]: certLikeKey }), {
      status: 200,
      headers: { 'content-type': 'application/json', 'cache-control': 'max-age=3600' }
    });
  }
  if (u.includes('identitytoolkit.googleapis.com')) {
    throw new Error('Unexpected accounts:lookup call on telemetry/maps route: ' + u);
  }
  if (u.includes('/documents/users/')) {
    throw new Error('Unexpected Firestore users GET on telemetry route: ' + u);
  }
  if (u.includes('/projects/cambus-owner-test/databases/(default)/documents/tenants?')) {
    return new Response(
      JSON.stringify({
        documents: [
          {
            name: 'projects/cambus-owner-test/databases/(default)/documents/tenants/alpha-campus',
            fields: {
              id: { stringValue: 'alpha-campus' },
              status: { stringValue: 'active' },
              customDomain: { stringValue: 'bus.alpha.edu' },
              customDomains: { arrayValue: { values: [{ stringValue: 'transit.alpha.edu' }] } },
              firebaseConfig: { mapValue: { fields: { projectId: { stringValue: 'cambus-test-proj' } } } }
            }
          }
        ]
      }),
      { status: 200 }
    );
  }
  if (u.includes('/documents/buses/bus-1')) {
    return new Response(
      JSON.stringify({
        fields: {
          number: { stringValue: 'B1' },
          tenantId: { stringValue: 'alpha-campus' },
          primaryDriver: { mapValue: { fields: { email: { stringValue: 'driver1@alpha.edu' } } } },
          secondaryDriver: { mapValue: { fields: { email: { stringValue: 'driver2@alpha.edu' } } } },
          driverEmails: {
            arrayValue: { values: [{ stringValue: 'driver1@alpha.edu' }, { stringValue: 'driver2@alpha.edu' }] }
          }
        }
      }),
      { status: 200 }
    );
  }
  if (u.includes('/documents/buses/bus-2')) {
    return new Response(
      JSON.stringify({
        fields: {
          number: { stringValue: 'B2' },
          tenantId: { stringValue: 'alpha-campus' },
          primaryDriver: { mapValue: { fields: { email: { stringValue: 'driver1@alpha.edu' } } } },
          secondaryDriver: { mapValue: { fields: { email: { stringValue: 'subdriver@alpha.edu' } } } },
          driverEmails: {
            arrayValue: { values: [{ stringValue: 'driver1@alpha.edu' }, { stringValue: 'subdriver@alpha.edu' }] }
          }
        }
      }),
      { status: 200 }
    );
  }
  if (u.includes('/documents/buses/bus-idle')) {
    return new Response(
      JSON.stringify({ fields: { number: { stringValue: 'B9' }, tenantId: { stringValue: 'alpha-campus' } } }),
      { status: 200 }
    );
  }
  if (u.includes('cambus-test-rtdb.firebaseio.com')) {
    const cleanPath = new URL(u).pathname.replace(/^\//, '').replace(/\.json$/, '');
    if (cleanPath === 'tenants') return new Response('{}', { status: 200 });
    if (init.method === 'PUT') {
      rtdbStore[cleanPath] = JSON.parse(init.body);
      return new Response(JSON.stringify(rtdbStore[cleanPath]), { status: 200 });
    }
    if (cleanPath === 'live_locations') {
      const out = {};
      for (const [k, v] of Object.entries(rtdbStore)) {
        if (k.startsWith('live_locations/')) {
          out[k.slice('live_locations/'.length)] = v;
        }
      }
      return new Response(JSON.stringify(out), { status: 200 });
    }
    return new Response(JSON.stringify(rtdbStore[cleanPath] || null), { status: 200 });
  }
  return new Response('{}', { status: 404 });
};

function makeMockRes() {
  const headers = {};
  return {
    statusCode: 200,
    headersSent: false,
    headers,
    body: null,
    setHeader(k, v) {
      headers[k.toLowerCase()] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(obj) {
      this.body = obj;
      this.headersSent = true;
      return this;
    },
    end(txt) {
      this.body = txt;
      this.headersSent = true;
    }
  };
}

const securityMod = await import(pathToFileURL(path.join(WORKSPACE, 'api/_security.js')).href);
securityMod.resetDynamicDomainsCache();
const busLocationHandler = (await import(pathToFileURL(path.join(WORKSPACE, 'api/bus-location.js')).href)).default;
const mapsConfigHandler = (await import(pathToFileURL(path.join(WORKSPACE, 'api/maps-config.js')).href)).default;

// 7a. maps-config strict CORS + dynamic custom tenant domain allowlist
{
  const customDomainRes = makeMockRes();
  await mapsConfigHandler(
    { method: 'OPTIONS', headers: { origin: 'https://bus.alpha.edu', host: 'bus.alpha.edu' }, query: {} },
    customDomainRes
  );
  assert.strictEqual(customDomainRes.statusCode, 204, 'Dynamic active customDomain must pass CORS OPTIONS');
  assert.strictEqual(customDomainRes.headers['access-control-allow-origin'], 'https://bus.alpha.edu');

  const customDomain2Res = makeMockRes();
  await mapsConfigHandler(
    { method: 'OPTIONS', headers: { origin: 'https://transit.alpha.edu', host: 'transit.alpha.edu' }, query: {} },
    customDomain2Res
  );
  assert.strictEqual(customDomain2Res.statusCode, 204, 'Dynamic customDomains entry must pass CORS OPTIONS');

  const evilOriginRes = makeMockRes();
  await mapsConfigHandler(
    { method: 'GET', headers: { origin: 'https://evil.vercel.app', host: 'cambusconnect.in' }, query: {} },
    evilOriginRes
  );
  assert.strictEqual(evilOriginRes.statusCode, 403, 'evil.vercel.app must be blocked with 403');

  const evilKeywordRes = makeMockRes();
  await mapsConfigHandler(
    { method: 'GET', headers: { origin: 'https://fake-cambusconnect.attacker.com', host: 'cambusconnect.in' }, query: {} },
    evilKeywordRes
  );
  assert.strictEqual(evilKeywordRes.statusCode, 403, 'spoofed domain containing cambusconnect must be blocked');

  const prodLocalhostRes = makeMockRes();
  await mapsConfigHandler(
    { method: 'GET', headers: { origin: 'http://localhost:5173', host: 'cambusconnect.in' }, query: {} },
    prodLocalhostRes
  );
  assert.strictEqual(prodLocalhostRes.statusCode, 403, 'localhost origin must be rejected in production');

  const unauthRes = makeMockRes();
  await mapsConfigHandler(
    { method: 'POST', headers: { origin: 'https://www.cambusconnect.in', host: 'cambusconnect.in' }, query: {} },
    unauthRes
  );
  assert.strictEqual(unauthRes.statusCode, 401, 'POST without Bearer token must return 401');

  const prevPid = process.env.FIREBASE_PROJECT_ID;
  delete process.env.FIREBASE_PROJECT_ID;
  const unsetRes = makeMockRes();
  await mapsConfigHandler(
    { method: 'POST', headers: { origin: 'https://cambusconnect.in', host: 'cambusconnect.in' }, query: {} },
    unsetRes
  );
  assert.strictEqual(unsetRes.statusCode, 500, 'Missing Firebase env must fail closed with 500');
  process.env.FIREBASE_PROJECT_ID = prevPid;
}
console.log('✅ 8. Dynamic custom CORS domains + strict vercel/spoof origin blocking verified');

// 7b. bus-location JWT claims, tenant precedence, substitute crew, anti-spoof, stop RTDB write, idle cache
{
  const studentJwt = signTestJwt({ email: 'stud1@alpha.edu', role: 'student', tenantId: 'alpha-campus', assignedBusId: 'bus-1' });
  const driver1Jwt = signTestJwt({ email: 'driver1@alpha.edu', role: 'driver', tenantId: 'alpha-campus', assignedBusId: 'bus-1' });
  const driver2Jwt = signTestJwt({ email: 'driver2@alpha.edu', role: 'driver', tenantId: 'alpha-campus', assignedBusId: 'bus-1' });
  const subDriverJwt = signTestJwt({ email: 'subdriver@alpha.edu', role: 'driver', tenantId: 'alpha-campus', assignedBusId: 'bus-99' });
  const rogueDriverJwt = signTestJwt({ email: 'rogue@alpha.edu', role: 'driver', tenantId: 'alpha-campus', assignedBusId: 'bus-99' });
  const otherTenantJwt = signTestJwt({ email: 'driver@beta.edu', role: 'driver', tenantId: 'beta-campus', assignedBusId: 'bus-1' });
  const adminJwt = signTestJwt({ email: 'admin@alpha.edu', role: 'admin', tenantId: 'alpha-campus' });

  // Custom domain host isolation: beta-campus token cannot post on bus.alpha.edu
  const crossHostRes = makeMockRes();
  await busLocationHandler(
    {
      method: 'POST',
      url: '/api/bus-location',
      headers: {
        authorization: `Bearer ${otherTenantJwt}`,
        origin: 'https://bus.alpha.edu',
        host: 'bus.alpha.edu',
        'x-forwarded-for': '10.1.1.0'
      },
      query: {},
      body: { busId: 'bus-1', lat: 22.71, lng: 75.85 }
    },
    crossHostRes
  );
  assert.strictEqual(crossHostRes.statusCode, 403, 'Cross-tenant token on custom domain must fail with 403');

  const studPostRes = makeMockRes();
  await busLocationHandler(
    {
      method: 'POST',
      url: '/api/bus-location',
      headers: { authorization: `Bearer ${studentJwt}`, 'x-forwarded-for': '10.1.1.1', host: 'cambusconnect.in' },
      query: {},
      body: { busId: 'bus-1', lat: 22.71, lng: 75.85, role: 'driver', roleTier: 'primary' }
    },
    studPostRes
  );
  assert.strictEqual(studPostRes.statusCode, 403, 'Student POST must be rejected with 403');

  const roguePostRes = makeMockRes();
  await busLocationHandler(
    {
      method: 'POST',
      url: '/api/bus-location',
      headers: { authorization: `Bearer ${rogueDriverJwt}`, 'x-forwarded-for': '10.1.1.10', host: 'cambusconnect.in' },
      query: {},
      body: { busId: 'bus-2', lat: 22.71, lng: 75.85 }
    },
    roguePostRes
  );
  assert.strictEqual(roguePostRes.statusCode, 403, 'Unassigned driver must be rejected by server bus check');

  const subPostRes = makeMockRes();
  await busLocationHandler(
    {
      method: 'POST',
      url: '/api/bus-location',
      headers: { authorization: `Bearer ${subDriverJwt}`, 'x-forwarded-for': '10.1.1.11', host: 'cambusconnect.in' },
      query: {},
      body: { busId: 'bus-2', lat: 22.715, lng: 75.855, speed: 24 }
    },
    subPostRes
  );
  assert.strictEqual(subPostRes.statusCode, 200, 'Substitute driver assigned to bus-2 must be allowed');
  assert.strictEqual(subPostRes.body.syncedToFirebase, true);

  const badJsonRes = makeMockRes();
  await busLocationHandler(
    {
      method: 'POST',
      url: '/api/bus-location',
      headers: { authorization: `Bearer ${driver1Jwt}`, 'x-forwarded-for': '10.1.1.2', host: 'cambusconnect.in' },
      query: {},
      body: '{bad-json'
    },
    badJsonRes
  );
  assert.strictEqual(badJsonRes.statusCode, 400, 'Malformed JSON must return 400');

  const d1Res = makeMockRes();
  await busLocationHandler(
    {
      method: 'POST',
      url: '/api/bus-location',
      headers: { authorization: `Bearer ${driver1Jwt}`, 'x-forwarded-for': '10.1.1.3', host: 'cambusconnect.in' },
      query: {},
      body: { busId: 'bus-1', lat: 22.7196, lng: 75.8577, speed: 32 }
    },
    d1Res
  );
  assert.strictEqual(d1Res.statusCode, 200);
  assert.strictEqual(d1Res.body.location.activeBroadcaster.priority, 1);

  const d2Res = makeMockRes();
  await busLocationHandler(
    {
      method: 'POST',
      url: '/api/bus-location',
      headers: { authorization: `Bearer ${driver2Jwt}`, 'x-forwarded-for': '10.1.1.4', host: 'cambusconnect.in' },
      query: {},
      body: { busId: 'bus-1', lat: 22.72, lng: 75.86, role: 'admin', roleTier: 'primary' }
    },
    d2Res
  );
  assert.strictEqual(d2Res.statusCode, 200);
  assert.strictEqual(d2Res.body.isStandby, true, 'Secondary driver must NOT spoof primary roleTier via req.body');

  const adminAllRes = makeMockRes();
  await busLocationHandler(
    {
      method: 'GET',
      url: '/api/bus-location?all=true',
      headers: { authorization: `Bearer ${adminJwt}`, 'x-forwarded-for': '10.1.1.5', host: 'cambusconnect.in' },
      query: { all: 'true' }
    },
    adminAllRes
  );
  assert.strictEqual(adminAllRes.statusCode, 200);
  assert.ok(adminAllRes.body.buses['bus-1'], 'Batched admin read must return bus-1 telemetry');

  const studAllRes = makeMockRes();
  await busLocationHandler(
    {
      method: 'GET',
      url: '/api/bus-location?all=true',
      headers: { authorization: `Bearer ${studentJwt}`, 'x-forwarded-for': '10.1.1.5', host: 'cambusconnect.in' },
      query: { all: 'true' }
    },
    studAllRes
  );
  assert.strictEqual(studAllRes.statusCode, 403, 'Student ?all=true must return 403');

  const stopRes = makeMockRes();
  await busLocationHandler(
    {
      method: 'POST',
      url: '/api/bus-location',
      headers: { authorization: `Bearer ${driver1Jwt}`, 'x-forwarded-for': '10.1.1.3', host: 'cambusconnect.in' },
      query: {},
      body: { busId: 'bus-1', action: 'stop' }
    },
    stopRes
  );
  assert.strictEqual(stopRes.statusCode, 200);
  assert.strictEqual(stopRes.body.stopped, true);
  assert.strictEqual(rtdbStore['live_locations/bus-1']?.active, false, 'action: stop must write active: false to RTDB');
  assert.ok(typeof rtdbStore['live_locations/bus-1']?.stoppedAt === 'number', 'action: stop must write stoppedAt timestamp');

  outboundCalls = [];
  const idleGet1 = makeMockRes();
  await busLocationHandler(
    {
      method: 'GET',
      url: '/api/bus-location?busId=bus-idle',
      headers: { authorization: `Bearer ${studentJwt}`, 'x-forwarded-for': '10.1.1.6', host: 'cambusconnect.in' },
      query: { busId: 'bus-idle' }
    },
    idleGet1
  );
  assert.strictEqual(idleGet1.statusCode, 404);
  assert.ok(outboundCalls.length >= 1);

  outboundCalls = [];
  const idleGet2 = makeMockRes();
  await busLocationHandler(
    {
      method: 'GET',
      url: '/api/bus-location?busId=bus-idle',
      headers: { authorization: `Bearer ${studentJwt}`, 'x-forwarded-for': '10.1.1.6', host: 'cambusconnect.in' },
      query: { busId: 'bus-idle' }
    },
    idleGet2
  );
  assert.strictEqual(idleGet2.statusCode, 404);
  assert.strictEqual(idleGet2.body.cacheHit, 'MEMORY');
  assert.strictEqual(outboundCalls.length, 0, '2nd idle GET within 30s must NOT hit Firestore/RTDB');

  for (let i = 0; i < 180; i += 1) {
    const r = makeMockRes();
    await busLocationHandler(
      {
        method: 'GET',
        url: '/api/bus-location?busId=bus-idle',
        headers: { authorization: `Bearer ${studentJwt}`, 'x-forwarded-for': '199.1.1.9', host: 'cambusconnect.in' },
        query: { busId: `bus-${i}` }
      },
      r
    );
    assert.notStrictEqual(r.statusCode, 429);
  }
  const blockedRes = makeMockRes();
  await busLocationHandler(
    {
      method: 'GET',
      url: '/api/bus-location?busId=bus-rotated-999',
      headers: { authorization: `Bearer ${studentJwt}`, 'x-forwarded-for': '199.1.1.9', host: 'cambusconnect.in' },
      query: { busId: 'bus-rotated-999' }
    },
    blockedRes
  );
  assert.strictEqual(blockedRes.statusCode, 429, 'Rotating busId must NOT bypass rate limiter');
}
console.log('✅ 9. api/bus-location.js multi-tenant precedence, substitute crew, anti-spoof & cache verified');

// 8. Test live local server.js process (static caching, 413 64KB cap, API shim)
const TEST_PORT = 3491;
const serverProc = spawn(process.execPath, ['server.js'], {
  cwd: WORKSPACE,
  env: { ...process.env, PORT: String(TEST_PORT) },
  stdio: ['ignore', 'pipe', 'pipe']
});

await new Promise((resolve, reject) => {
  const timeout = setTimeout(() => reject(new Error('server.js failed to start in time')), 5000);
  serverProc.stdout.on('data', (chunk) => {
    if (String(chunk).includes(`running on port ${TEST_PORT}`)) {
      clearTimeout(timeout);
      resolve();
    }
  });
  serverProc.stderr.on('data', (chunk) => {
    console.error('[server stderr]', String(chunk));
  });
});

function httpRequest(method, reqPath, bodyStr = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { hostname: '127.0.0.1', port: TEST_PORT, path: reqPath, method },
      (res) => {
        let data = '';
        res.on('data', (d) => { data += d; });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
      }
    );
    req.on('error', reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

try {
  const indexRes = await httpRequest('GET', '/');
  assert.strictEqual(indexRes.status, 200);
  assert.strictEqual(indexRes.headers['cache-control'], 'no-cache, no-store, must-revalidate');

  if (jsAssets.length > 0) {
    const assetJs = jsAssets[0];
    const assetRes = await httpRequest('GET', `/assets/${assetJs}`);
    assert.strictEqual(assetRes.status, 200);
    assert.strictEqual(assetRes.headers['cache-control'], 'public, max-age=31536000, immutable');
  }

  const oversized = JSON.stringify({ pad: 'A'.repeat(70 * 1024) });
  const overRes = await httpRequest('POST', '/api/bus-location', oversized);
  assert.strictEqual(overRes.status, 413, 'server.js must return 413 Payload Too Large above 64KB');

  const missingApiRes = await httpRequest('GET', '/api/does-not-exist');
  assert.strictEqual(missingApiRes.status, 404);

  const unauthApiRes = await httpRequest('GET', '/api/maps-config');
  assert.strictEqual(unauthApiRes.status, 401);

  console.log('✅ 10. server.js live HTTP checks passed (Cache-Control, 64KB cap, res shims, 0 ReferenceErrors)');
} finally {
  serverProc.kill();
}

// 11. Verify SOS security rules, cooldown node, always-on Admin listener & bundle isolation
assert(fsRules.includes('function isValidSosCreate(data)'), 'firestore.rules must define isValidSosCreate helper');
assert(fsRules.includes('match /sos_alerts/{alertId}'), 'firestore.rules must guard sos_alerts collection');
assert(fsRules.includes("resource.data.get('userUid', '') == request.auth.uid"), 'firestore.rules must restrict sender get to own userUid');
assert(fsRules.includes('allow list: if isAdmin() && sameTenant(resource.data);'), 'firestore.rules must restrict root sos_alerts list to admin');
assert(fsRules.includes('allow list: if inTenant(tenantId) && isAdmin();'), 'firestore.rules must restrict tenant sos_alerts list to admin');

const sosCooldownRule = rtdbRules.rules?.tenants?.$tenantId?.sos_cooldowns?.$uid;
assert(sosCooldownRule?.['.write']?.includes('>= 60000'), 'RTDB sos_cooldowns rule must enforce 60s cooldown');
assert(sosCooldownRule?.['.validate']?.includes('newData.val() === now'), 'RTDB sos_cooldowns must require server timestamp');

const activeSosRule = rtdbRules.rules?.tenants?.$tenantId?.active_sos;
assert(activeSosRule?.['.read']?.includes("auth.token.role == 'admin'") && !activeSosRule?.['.read']?.includes("'student'"), 'RTDB active_sos .read must exclude students and drivers');
assert(!activeSosRule?.$alertId?.['.write']?.includes('userEmail'), 'RTDB active_sos .write must not rely on case-sensitive userEmail match');
assert(activeSosRule?.$alertId?.['.write']?.includes("newData.child('userUid').val() === auth.uid"), 'RTDB active_sos .write must enforce auth.uid ownership');
assert(activeSosRule?.$alertId?.['.write']?.includes("newData.parent().parent().child('sos_cooldowns').child(auth.uid).val() === now"), 'RTDB active_sos create must require atomic cooldown write');
assert(activeSosRule?.$alertId?.['.write']?.includes("!data.exists() && newData.exists()"), 'RTDB active_sos must prevent student overwrite/delete of existing alerts');

const sosSvcSrc = fs.readFileSync(path.join(WORKSPACE, 'src', 'services', 'sos.js'), 'utf8');
assert(sosSvcSrc.includes('rtdbServerTimestamp()') && sosSvcSrc.includes('rtdbUpdate('), 'sos.js must atomically update cooldown + active_sos via rtdbUpdate');
assert(sosSvcSrc.includes('getIdToken(true)'), 'sos.js must force-refresh ID token if claims.tenantId is missing');
assert(sosSvcSrc.includes('subscribeToActiveSosRTDB') && !sosSvcSrc.slice(sosSvcSrc.indexOf('export function subscribeToActiveSosRTDB')).includes('visibilitychange'), 'subscribeToActiveSosRTDB must NOT detach on hidden tab');
assert(sosSvcSrc.includes('getRtdbLocationPath'), 'sos.js must include bus RTDB GPS fallback');

assert(studentDashSrc.includes('SosEmergencyButton'), 'StudentDashboard must mount SosEmergencyButton');
assert(studentTrackSrc.includes('SosEmergencyButton'), 'StudentTrack must mount SosEmergencyButton');
const driverDashSrc = fs.readFileSync(path.join(WORKSPACE, 'src', 'pages', 'driver', 'Dashboard.jsx'), 'utf8');
assert(driverDashSrc.includes('SosEmergencyButton'), 'DriverDashboard must mount SosEmergencyButton');
const appShellSrc = fs.readFileSync(path.join(WORKSPACE, 'src', 'components', 'layout', 'AppShell.jsx'), 'utf8');
assert(appShellSrc.includes("lazy(() =>") && appShellSrc.includes("AdminSosBanner"), 'AppShell must lazy-load AdminSosBanner only for admin sessions');

if (fs.existsSync(assetsDir)) {
  const entryJsFile = jsAssets.find((f) => /^index-.*\.js$/.test(f));
  if (entryJsFile) {
    const entryCode = fs.readFileSync(path.join(assetsDir, entryJsFile), 'utf8');
    assert(!entryCode.includes('Mute SOS chime') && !entryCode.includes('Acknowledge SOS'), 'AdminSosBanner UI must not be statically bundled in entry index chunk');
  }
}
console.log('✅ 11. SOS Firestore/RTDB security, 60s server cooldown, background Admin listener & lazy bundle verified');

// 12. Verify api/sync-claims.js zero-SDK OAuth2 + Firestore REST + Identity Toolkit accounts:update flow
{
  const syncMod = await import(pathToFileURL(path.join(WORKSPACE, 'api/sync-claims.js')).href);
  const syncClaimsHandler = syncMod.default;
  syncMod.resetServiceAccountTokenCache();

  const { privateKey: saPrivateKey, publicKey: saPublicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const saPublicPem = saPublicKey.export({ type: 'spki', format: 'pem' }).toString();
  const saPrivatePemEscaped = saPrivateKey.export({ type: 'pkcs8', format: 'pem' }).toString().replace(/\n/g, '\\n');

  const prevFetch = globalThis.fetch;
  let oauthCalls = 0;
  let lastAccountUpdate = null;

  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.includes('securetoken@system.gserviceaccount.com')) {
      return new Response(JSON.stringify({ [KID]: certLikeKey }), {
        status: 200,
        headers: { 'content-type': 'application/json', 'cache-control': 'max-age=3600' }
      });
    }
    if (u === 'https://oauth2.googleapis.com/token') {
      oauthCalls += 1;
      const params = new URLSearchParams(String(init.body || ''));
      assert.strictEqual(params.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
      const assertion = params.get('assertion');
      const [h, p, s] = String(assertion || '').split('.');
      assert.ok(h && p && s, 'OAuth assertion must be RS256 JWT');
      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(`${h}.${p}`);
      verifier.end();
      assert.ok(verifier.verify(saPublicPem, Buffer.from(s, 'base64url')), 'OAuth assertion signature must validate against SA private key');
      return new Response(JSON.stringify({ access_token: 'mock-sa-oauth-token', expires_in: 3600 }), { status: 200 });
    }
    if (u.includes('firestore.googleapis.com')) {
      assert.strictEqual(init.headers?.Authorization, 'Bearer mock-sa-oauth-token', 'Firestore REST calls must use cached SA access token');
      if (u.includes('/documents/users/student1%40alpha.edu')) {
        return new Response(
          JSON.stringify({
            name: 'projects/cambus-test-proj/databases/(default)/documents/users/student1@alpha.edu',
            fields: {
              role: { stringValue: 'student' },
              tenantId: { stringValue: 'alpha-campus' },
              assignedBusNumber: { stringValue: 'B1' },
              status: { stringValue: 'Active' }
            }
          }),
          { status: 200 }
        );
      }
      if (u.includes('/documents/buses?')) {
        return new Response(
          JSON.stringify({
            documents: [
              {
                name: 'projects/cambus-test-proj/databases/(default)/documents/buses/bus-1',
                fields: { number: { stringValue: 'B1' }, tenantId: { stringValue: 'alpha-campus' } }
              }
            ]
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    }
    if (u === 'https://identitytoolkit.googleapis.com/v1/projects/cambus-test-proj/accounts:update') {
      assert.strictEqual(init.headers?.Authorization, 'Bearer mock-sa-oauth-token');
      lastAccountUpdate = JSON.parse(init.body);
      return new Response(JSON.stringify({ localId: lastAccountUpdate.localId }), { status: 200 });
    }
    throw new Error('Unexpected fetch during sync-claims test: ' + u);
  };

  try {
    const studentJwt = signTestJwt({ sub: 'uid-student-99', email: 'student1@alpha.edu' });
    const unknownJwt = signTestJwt({ sub: 'uid-unknown-1', email: 'unknown@alpha.edu' });

    // (a) Unauthenticated request -> 401
    const res401 = makeMockRes();
    await syncClaimsHandler(
      { method: 'POST', headers: { host: 'cambusconnect.in' }, body: {} },
      res401
    );
    assert.strictEqual(res401.statusCode, 401, 'Unauthenticated POST /api/sync-claims must return 401');

    // (b) Missing FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY -> fails closed 500
    delete process.env.FIREBASE_CLIENT_EMAIL;
    delete process.env.FIREBASE_PRIVATE_KEY;
    const res500 = makeMockRes();
    await syncClaimsHandler(
      { method: 'POST', headers: { host: 'cambusconnect.in', authorization: `Bearer ${studentJwt}` }, body: {} },
      res500
    );
    assert.strictEqual(res500.statusCode, 500, 'Missing SA credentials must fail closed with 500');

    // Configure SA credentials
    process.env.FIREBASE_CLIENT_EMAIL = 'firebase-adminsdk-test@cambus-test-proj.iam.gserviceaccount.com';
    process.env.FIREBASE_PRIVATE_KEY = saPrivatePemEscaped;

    // (c) Valid user with spoofed req.body.role='admin' -> ignores body, stamps authoritative student claims -> 200
    const res200 = makeMockRes();
    await syncClaimsHandler(
      {
        method: 'POST',
        headers: { host: 'cambusconnect.in', authorization: `Bearer ${studentJwt}` },
        body: { role: 'admin', tenantId: 'evil-tenant', uid: 'spoofed-uid' }
      },
      res200
    );
    assert.strictEqual(res200.statusCode, 200, 'Authorized user must return 200');
    assert.strictEqual(res200.body.synced, true);
    assert.deepStrictEqual(res200.body.claims, {
      role: 'student',
      tenantId: 'alpha-campus',
      assignedBusId: 'bus-1',
      revoked: false
    });
    assert.strictEqual(lastAccountUpdate.localId, 'uid-student-99', 'Must stamp verified JWT localId, never req.body.uid');
    assert.deepStrictEqual(JSON.parse(lastAccountUpdate.customAttributes), res200.body.claims);
    assert.strictEqual(oauthCalls, 1);

    // (d) Unknown user with no Firestore profile -> 403 (reusing cached SA OAuth token)
    const res403 = makeMockRes();
    await syncClaimsHandler(
      { method: 'POST', headers: { host: 'cambusconnect.in', authorization: `Bearer ${unknownJwt}` }, body: {} },
      res403
    );
    assert.strictEqual(res403.statusCode, 403, 'Unknown user with no Firestore profile must return 403');
    assert.strictEqual(oauthCalls, 1, 'SA OAuth access token must stay cached across invocations');

    // (e) AuthContext automatic sync wiring check
    assert(authCtxSrc.includes('/api/sync-claims') && authCtxSrc.includes('getIdToken(true)'), 'AuthContext must call /api/sync-claims and refresh ID token');
  } finally {
    globalThis.fetch = prevFetch;
    delete process.env.FIREBASE_CLIENT_EMAIL;
    delete process.env.FIREBASE_PRIVATE_KEY;
    syncMod.resetServiceAccountTokenCache();
  }
}
console.log('✅ 12. api/sync-claims.js OAuth2 JWT signing, spoof immunity, fail-closed 500 & 403 verified');

console.log('=== ALL MULTI-TENANT, SECURITY, RTDB & MAPS VERIFICATION CHECKS PASSED ===');
