// src/App.jsx
import React, { useEffect, useLayoutEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useParams, useLocation } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { TenantProvider, useTenant } from './contexts/TenantContext';
import { ToastProvider, useToast } from './contexts/ToastContext';
import { AppShell } from './components/layout/AppShell';
import { DEFAULT_SAAS_BRANDING } from './services/tenants';
import { applyBrandThemeColor } from './utils/theme';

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

// Driver pages (Distinct Views)
import { DriverDashboard } from './pages/driver/Dashboard';
import { DriverScanPass } from './pages/driver/ScanPass';
import { DriverSchedule } from './pages/driver/Schedule';
import { DriverAlerts } from './pages/driver/Alerts';
import { DriverSupport } from './pages/driver/Support';

// Admin pages
import { AdminDashboard } from './pages/admin/Dashboard';
import { AdminTracking } from './pages/admin/Tracking';
import { AdminBuses } from './pages/admin/Buses';
import { AdminRoutes } from './pages/admin/Routes';
import { AdminStudents } from './pages/admin/Students';
import { AdminStaff } from './pages/admin/Staff';
import { AdminShifts } from './pages/admin/Shifts';
import { AdminScanPass } from './pages/admin/AdminScanPass';
import { AdminNotifications } from './pages/admin/Notifications';
import { AdminHelpDesk } from './pages/admin/HelpDesk';
import { AdminSettings } from './pages/admin/Settings';

// Owner pages
import { OwnerLogin } from './pages/owner/OwnerLogin';
import { OwnerDashboard } from './pages/owner/Dashboard';
import { OwnerTenants } from './pages/owner/Tenants';
import { OwnerSettings } from './pages/owner/Settings';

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

const CAMPUS_PORTAL_PREFIXES = ['/student', '/driver', '/conductor', '/admin'];

function isCampusPortalPath(pathname = '') {
  return CAMPUS_PORTAL_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

/**
 * Applies institute brand colors strictly inside campus portals (/student, /driver, /admin),
 * keeping universal /login, public landing (/), and Owner Control Plane (/owner/*) in default blue.
 */
function RouteThemeSync() {
  const location = useLocation();
  const { tenant, tenantKey } = useTenant();
  const pathname = location?.pathname || '/';
  const isCampusRoute = isCampusPortalPath(pathname);
  const isOwnerRoute = pathname === '/owner' || pathname.startsWith('/owner/');

  useLayoutEffect(() => {
    if (isCampusRoute) {
      const primaryHex = tenant?.branding?.colors?.primary || DEFAULT_SAAS_BRANDING.colors.primary;
      applyBrandThemeColor(primaryHex);
      if (tenant?.branding?.shortName && tenantKey !== 'default') {
        document.title = `${tenant.branding.shortName} · Cambus Connect`;
      } else {
        document.title = 'Cambus Connect — Intelligent Campus Transit Platform';
      }
      return;
    }

    applyBrandThemeColor(DEFAULT_SAAS_BRANDING.colors.primary);
    document.title = isOwnerRoute
      ? 'Owner Control Plane · Cambus Connect'
      : 'Cambus Connect — Intelligent Campus Transit Platform';
  }, [isCampusRoute, isOwnerRoute, tenant, tenantKey]);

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
          </BrowserRouter>
        </ToastProvider>
      </AuthProvider>
    </TenantProvider>
  );
}

export default App;
