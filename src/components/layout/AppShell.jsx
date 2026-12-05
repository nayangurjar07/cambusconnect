// src/components/layout/AppShell.jsx
import React, { useState, useEffect, lazy, Suspense } from 'react';
import { Outlet, Navigate, useLocation } from 'react-router-dom';
import { ShieldAlert, LogOut } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { MobileNav } from './MobileNav';
import { Button } from '../ui/Button';
import { useAuth } from '../../contexts/AuthContext';
import { useTenant } from '../../contexts/TenantContext';
import { getHomePathForRole } from '../../config/navigation';
import { PRIMARY_TENANT_SLUG, isDedicatedCampusFirebaseActive } from '../../config/firebase';

const AdminSosBanner = lazy(() =>
  import('../domain/AdminSosBanner').then((mod) => ({ default: mod.AdminSosBanner }))
);

export function AppShell({ allowedRole }) {
  const {
    isAuthenticated,
    role,
    tenantId,
    loading,
    logout,
    isOwnerFirebaseConfigured,
    ownerAuthenticated,
    ownerRole,
    ownerLoading
  } = useAuth();
  const { tenantKey, tenantStatus, tenantNotFound, isSubdomainLocked, changeTenant, campusFirebaseVersion } = useTenant();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const location = useLocation();

  const isOwnerPortal = allowedRole === 'owner';
  const effectiveLoading = isOwnerPortal ? ownerLoading : loading;
  const effectiveRole = isOwnerPortal ? ownerRole : role;
  const isOwner = effectiveRole === 'owner' || effectiveRole === 'superadmin';

  // Keep non-owner session synchronized with their authoritative Firestore tenant partition
  useEffect(() => {
    if (!isOwnerPortal && isAuthenticated && role && !isOwner && !isSubdomainLocked && tenantId && tenantKey !== tenantId) {
      changeTenant(tenantId).catch((err) => console.error('Tenant sync error:', err));
    }
  }, [isOwnerPortal, isAuthenticated, role, isOwner, isSubdomainLocked, tenantId, tenantKey, changeTenant]);

  if (effectiveLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="flex flex-col items-center gap-2.5">
          <div className="w-7 h-7 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
          <p className="text-xs font-medium text-slate-500">Loading workspace...</p>
        </div>
      </div>
    );
  }

  // Isolated Owner Control-Plane Gate: requires dedicated Owner Firebase + Owner session
  if (isOwnerPortal) {
    if (!isOwnerFirebaseConfigured || !ownerAuthenticated || !isOwner) {
      return <Navigate to="/owner/login" state={{ from: location }} replace />;
    }
  } else {
    // Zero-Trust Campus Guard: Both authenticated Firebase user AND verified non-revoked Firestore role are required
    if (!isAuthenticated || !role || role === 'revoked') {
      return <Navigate to="/login" state={{ from: location }} replace />;
    }
  }

  // Subdomain Isolation Guard: Prevent a campus user from accessing another subdomain's workspace
  const matchesPrimaryAlias =
    !isDedicatedCampusFirebaseActive() &&
    ['default', PRIMARY_TENANT_SLUG].includes(tenantId) &&
    ['default', PRIMARY_TENANT_SLUG].includes(tenantKey);
  if (!isOwnerPortal && isSubdomainLocked && !isOwner && tenantKey !== 'default' && tenantId && tenantId !== tenantKey && !matchesPrimaryAlias) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-rose-200 rounded-2xl p-6 text-center shadow-sm space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">Campus Partition Mismatch</h2>
          <p className="text-sm text-slate-600">
            Your account belongs to campus partition <code className="font-mono font-bold">{tenantId}</code> and cannot access <code className="font-mono font-bold">{tenantKey}</code>.
          </p>
          <Button variant="primary" size="sm" icon={LogOut} onClick={() => logout()}>
            Sign Out &amp; Switch Account
          </Button>
        </div>
      </div>
    );
  }

  // Block non-owners when campus subdomain does not exist or has been suspended by Owner
  if (!isOwner && (tenantNotFound || tenantStatus === 'suspended' || tenantStatus === 'decommissioned')) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-amber-200 rounded-2xl p-6 text-center shadow-sm space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">
            {tenantNotFound ? 'Campus Subdomain Not Found' : 'Campus Workspace Suspended'}
          </h2>
          <p className="text-sm text-slate-600">
            {tenantNotFound
              ? `No active tenant configuration was found for "${tenantKey}". Please check your campus portal URL.`
              : 'This campus transit portal is currently suspended. Contact platform administration.'}
          </p>
          <Button variant="outline" size="sm" icon={LogOut} onClick={() => logout()}>
            Return to Sign In
          </Button>
        </div>
      </div>
    );
  }

  const isRoleAllowed = (expected, actual) => {
    if (!expected) return true;
    if (Array.isArray(expected)) return expected.includes(actual);
    if (expected === 'driver') return actual === 'driver' || actual === 'conductor';
    if (expected === 'owner') return actual === 'owner' || actual === 'superadmin';
    if (expected === 'admin') return actual === 'admin' || actual === 'owner' || actual === 'superadmin';
    return actual === expected;
  };

  if (allowedRole && !isRoleAllowed(allowedRole, effectiveRole)) {
    return <Navigate to={getHomePathForRole(effectiveRole)} replace />;
  }

  return (
    <div className="h-screen w-full overflow-hidden bg-slate-50 flex">
      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <div className="flex-1 flex flex-col min-w-0 w-full lg:pl-[240px]">
        <Topbar onOpenSidebar={() => setSidebarOpen(true)} />

        {!isOwnerPortal && (allowedRole === 'admin' || effectiveRole === 'admin') && (
          <Suspense fallback={null}>
            <AdminSosBanner />
          </Suspense>
        )}

        <main className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-5 pb-20 lg:pb-6">
          <Outlet key={`${tenantKey}-${campusFirebaseVersion}`} />
        </main>

        <MobileNav />
      </div>
    </div>
  );
}
