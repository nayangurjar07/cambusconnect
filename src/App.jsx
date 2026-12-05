// src/App.jsx
import React, { useEffect, useLayoutEffect, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useParams, useLocation } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { TenantProvider, useTenant } from './contexts/TenantContext';
import { ToastProvider, useToast } from './contexts/ToastContext';
import { AppShell } from './components/layout/AppShell';
import { DEFAULT_BRAND_BLUE, applyBrandThemeColor } from './utils/theme';

const lazyNamed = (loader, exportName) =>
  lazy(() => loader().then((mod) => ({ default: mod[exportName] })));

function PageLoader() {
  return (
    <div className="min-h-[60vh] bg-slate-50 flex items-center justify-center p-6">
      <div className="flex flex-col items-center gap-2.5">
        <div className="w-7 h-7 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs font-medium text-slate-500">Loading view...</p>
      </div>
    </div>
  );
}

// Public pages
import { LandingPage } from './pages/Landing';
import { LoginPage } from './pages/Login';
import { NotFoundPage } from './pages/NotFound';

// Student pages
import { StudentDashboard } from './pages/student/Dashboard';
import { StudentTrack } from './pages/student/Track';
import { StudentBusPass } from './pages/student/BusPass';
import { StudentSearch } from './pages/student/Search';
import { StudentNotifications } from './pages/student/Notifications';
import { StudentLostFound } from './pages/student/LostFound';
import { StudentSupport } from './pages/student/Support';
import { StudentProfile } from './pages/student/Profile';

// Lazy-loaded Driver pages
const DriverDashboard = lazyNamed(() => import('./pages/driver/Dashboard'), 'DriverDashboard');
const DriverScanPass = lazyNamed(() => import('./pages/driver/ScanPass'), 'DriverScanPass');
const DriverSchedule = lazyNamed(() => import('./pages/driver/Schedule'), 'DriverSchedule');
const DriverAlerts = lazyNamed(() => import('./pages/driver/Alerts'), 'DriverAlerts');
const DriverSupport = lazyNamed(() => import('./pages/driver/Support'), 'DriverSupport');

// Lazy-loaded Admin pages
const AdminDashboard = lazyNamed(() => import('./pages/admin/Dashboard'), 'AdminDashboard');
const AdminTracking = lazyNamed(() => import('./pages/admin/Tracking'), 'AdminTracking');
const AdminBuses = lazyNamed(() => import('./pages/admin/Buses'), 'AdminBuses');
const AdminRoutes = lazyNamed(() => import('./pages/admin/Routes'), 'AdminRoutes');
const AdminStudents = lazyNamed(() => import('./pages/admin/Students'), 'AdminStudents');
const AdminStaff = lazyNamed(() => import('./pages/admin/Staff'), 'AdminStaff');
const AdminShifts = lazyNamed(() => import('./pages/admin/Shifts'), 'AdminShifts');
const AdminScanPass = lazyNamed(() => import('./pages/admin/AdminScanPass'), 'AdminScanPass');
const AdminNotifications = lazyNamed(() => import('./pages/admin/Notifications'), 'AdminNotifications');
const AdminHelpDesk = lazyNamed(() => import('./pages/admin/HelpDesk'), 'AdminHelpDesk');
const AdminSettings = lazyNamed(() => import('./pages/admin/Settings'), 'AdminSettings');

// Lazy-loaded Owner Control-Plane pages (isolated from student/driver bundles)
const OwnerLogin = lazyNamed(() => import('./pages/owner/OwnerLogin'), 'OwnerLogin');
const OwnerDashboard = lazyNamed(() => import('./pages/owner/Dashboard'), 'OwnerDashboard');
const OwnerTenants = lazyNamed(() => import('./pages/owner/Tenants'), 'OwnerTenants');
const OwnerSettings = lazyNamed(() => import('./pages/owner/Settings'), 'OwnerSettings');

function TenantEntryRedirect() {
  const { tenantSlug } = useParams();
  const { changeTenant } = useTenant();

  useEffect(() => {
    if (tenantSlug) {
      changeTenant(tenantSlug).catch(() => {});
    }
  }, [tenantSlug, changeTenant]);

  const slug = encodeURIComponent(String(tenantSlug || 'default').toLowerCase().trim());
  return <Navigate to={`/login?tenant=${slug}`} replace />;
}

function NetworkStatusListener() {
  const { showError, showSuccess } = useToast();

  useEffect(() => {
    const handleOffline = () => showError("You are offline. Some features may be unavailable.");
    const handleOnline = () => showSuccess("Back online! Connection restored.");

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);

    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [showError, showSuccess]);

  return null;
}

const CAMPUS_TITLE_PREFIXES = ['/student', '/driver', '/conductor', '/admin'];
const STAFF_BRAND_ACCENT_PREFIXES = ['/driver', '/conductor', '/admin'];

function matchesPrefix(pathname = '', prefixes = []) {
  return prefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

/**
 * Locks /login, /, /student/*, and /owner/* to fixed Enterprise Transit Blue (#2563EB).
 * Optional Owner-configured tenant accent (--brand-primary) applies only to Admin/Driver portals.
 */
function RouteThemeSync() {
  const location = useLocation();
  const { tenant, tenantKey } = useTenant();
  const pathname = location?.pathname || '/';
  const isCampusRoute = matchesPrefix(pathname, CAMPUS_TITLE_PREFIXES);
  const isStaffBrandRoute = matchesPrefix(pathname, STAFF_BRAND_ACCENT_PREFIXES);
  const isOwnerRoute = pathname === '/owner' || pathname.startsWith('/owner/');

  useLayoutEffect(() => {
    if (isStaffBrandRoute) {
      const primaryHex = tenant?.branding?.colors?.primary || DEFAULT_BRAND_BLUE;
      applyBrandThemeColor(primaryHex);
    } else {
      applyBrandThemeColor(DEFAULT_BRAND_BLUE);
    }

    if (isCampusRoute) {
      if (tenant?.branding?.shortName && tenantKey !== 'default') {
        document.title = `${tenant.branding.shortName} · Cambus Connect`;
      } else {
        document.title = 'Cambus Connect — Intelligent Campus Transit Platform';
      }
      return;
    }

    document.title = isOwnerRoute
      ? 'Owner Control Plane · Cambus Connect'
      : 'Cambus Connect — Intelligent Campus Transit Platform';
  }, [isCampusRoute, isStaffBrandRoute, isOwnerRoute, tenant, tenantKey]);

  return null;
}

export function App() {
  return (
    <TenantProvider>
      <AuthProvider>
        <ToastProvider>
          <NetworkStatusListener />
          <BrowserRouter>
            <RouteThemeSync />
            <Suspense fallback={<PageLoader />}>
              <Routes>
              {/* Public & Path-Based Multi-Tenant Routes (Zero-Subdomain Support) */}
              <Route path="/" element={<LandingPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/c/:tenantSlug" element={<TenantEntryRedirect />} />
              <Route path="/c/:tenantSlug/*" element={<TenantEntryRedirect />} />

              {/* Student Portal */}
              <Route path="/student" element={<AppShell allowedRole="student" />}>
                <Route index element={<Navigate to="/student/home" replace />} />
                <Route path="home" element={<StudentDashboard />} />
                <Route path="dashboard" element={<Navigate to="/student/home" replace />} />
                <Route path="track" element={<StudentTrack />} />
                <Route path="bus-pass" element={<StudentBusPass />} />
                <Route path="search" element={<StudentSearch />} />
                <Route path="notifications" element={<StudentNotifications />} />
                <Route path="lost-found" element={<StudentLostFound />} />
                <Route path="support" element={<StudentSupport />} />
                <Route path="profile" element={<StudentProfile />} />
              </Route>

              {/* Driver & Conductor Portal (Distinct Pages) */}
              <Route path="/driver" element={<AppShell allowedRole="driver" />}>
                <Route index element={<Navigate to="/driver/dashboard" replace />} />
                <Route path="dashboard" element={<DriverDashboard />} />
                <Route path="scan-pass" element={<DriverScanPass />} />
                <Route path="schedule" element={<DriverSchedule />} />
                <Route path="alerts" element={<DriverAlerts />} />
                <Route path="support" element={<DriverSupport />} />
              </Route>

              {/* Conductor Portal Aliases */}
              <Route path="/conductor" element={<Navigate to="/driver/dashboard" replace />} />
              <Route path="/conductor/dashboard" element={<Navigate to="/driver/dashboard" replace />} />
              <Route path="/conductor/scan-pass" element={<Navigate to="/driver/scan-pass" replace />} />
              <Route path="/conductor/schedule" element={<Navigate to="/driver/schedule" replace />} />
              <Route path="/conductor/alerts" element={<Navigate to="/driver/alerts" replace />} />
              <Route path="/conductor/*" element={<Navigate to="/driver/dashboard" replace />} />

              {/* Admin Portal */}
              <Route path="/admin" element={<AppShell allowedRole="admin" />}>
                <Route index element={<Navigate to="/admin/dashboard" replace />} />
                <Route path="dashboard" element={<AdminDashboard />} />
                <Route path="track" element={<AdminTracking />} />
                <Route path="buses" element={<AdminBuses />} />
                <Route path="routes" element={<AdminRoutes />} />
                <Route path="students" element={<AdminStudents />} />
                <Route path="staff" element={<AdminStaff />} />
                <Route path="shifts" element={<AdminShifts />} />
                <Route path="scan-pass" element={<AdminScanPass />} />
                <Route path="notifications" element={<AdminNotifications />} />
                <Route path="helpdesk" element={<AdminHelpDesk />} />
                <Route path="settings" element={<AdminSettings />} />
              </Route>

              {/* Owner Portal (Isolated Control-Plane Firebase) */}
              <Route path="/owner/login" element={<OwnerLogin />} />
              <Route path="/owner" element={<AppShell allowedRole="owner" />}>
                <Route index element={<Navigate to="/owner/dashboard" replace />} />
                <Route path="dashboard" element={<OwnerDashboard />} />
                <Route path="tenants" element={<OwnerTenants />} />
                <Route path="settings" element={<OwnerSettings />} />
              </Route>

              {/* 404 Catch-All */}
              <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </ToastProvider>
      </AuthProvider>
    </TenantProvider>
  );
}

export default App;
