// src/components/layout/Sidebar.jsx
import React, { useState, useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Bus, LogOut, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTenant } from '../../contexts/TenantContext';
import { getNavGroupsForRole } from '../../config/navigation';
import { PRIMARY_TENANT_SLUG } from '../../config/firebase';

export function Sidebar({ isOpen, onClose }) {
  const { role, profile, logout, ownerRole, ownerProfile, ownerLogout } = useAuth();
  const { branding, tenantKey } = useTenant();
  const location = useLocation();
  const [pendingPath, setPendingPath] = useState(null);

  const isOwnerRoute = location.pathname.startsWith('/owner');
  const activeRole = isOwnerRoute ? ownerRole : role;
  const activeProfile = isOwnerRoute ? ownerProfile : profile;

  useEffect(() => {
    setPendingPath(null);
  }, [location.pathname]);

  const handleLogout = async () => {
    if (isOwnerRoute) {
      await ownerLogout();
      window.location.replace('/owner/login');
      return;
    }
    const returnSlug = tenantKey;
    if (typeof window !== 'undefined' && window.CambusCache && typeof window.CambusCache.clearAll === 'function') {
      window.CambusCache.clearAll();
    }
    await logout();
    localStorage.clear();
    sessionStorage.clear();
    const loginDest =
      returnSlug && returnSlug !== 'default' && returnSlug !== PRIMARY_TENANT_SLUG
        ? `/login?tenant=${encodeURIComponent(returnSlug)}`
        : '/login';
    window.location.replace(loginDest);
  };

  const handleNavClick = (path) => {
    setPendingPath(path);
    if (onClose) onClose();
  };

  const navGroups = getNavGroupsForRole(activeRole);

  return (
    <>
      {/* Mobile / Tablet Backdrop */}
      {isOpen && (
        <div
          onClick={onClose}
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-[2px] z-40 lg:hidden"
        />
      )}

      {/* Sidebar */}
      <aside className={`
        fixed top-0 left-0 bottom-0 w-64 sm:w-60 bg-white border-r border-slate-200 z-50
        flex flex-col transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]
        lg:translate-x-0
        ${isOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'}
      `}>
        {/* Brand */}
        <div className="h-16 px-4 sm:px-5 flex items-center justify-between gap-2 border-b border-slate-100 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-500 to-blue-700 flex items-center justify-center text-white shrink-0 shadow-lg shadow-blue-600/30">
              <Bus className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <span className="text-sm font-bold text-slate-800 block leading-tight truncate">
                {branding?.shortName ? `${branding.shortName} Transit` : 'Cambus Connect'}
              </span>
              <span className="text-[11px] font-medium text-slate-500 block leading-tight truncate">Campus Mobility</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="w-8 h-8 rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 flex items-center justify-center lg:hidden shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto py-4 px-3 space-y-5">
          {navGroups.map((group, gi) => (
            <div key={gi}>
              <div className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-400">
                {group.label}
              </div>
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isItemActive = pendingPath !== null ? pendingPath === item.path : location.pathname === item.path;

                  return (
                    <NavLink
                      key={item.path}
                      to={item.path}
                      end={true}
                      onClick={() => handleNavClick(item.path)}
                      className={`
                        flex items-center gap-3 px-3 py-2.5 lg:py-2 rounded-xl text-sm transition-all duration-200 relative cursor-pointer
                        ${isItemActive
                          ? 'bg-blue-600/10 text-blue-700 font-semibold'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'}
                      `}
                    >
                      <Icon className={`w-4 h-4 shrink-0 transition-colors ${isItemActive ? 'text-blue-600' : 'text-slate-400'}`} />
                      <span className="truncate">{item.label}</span>
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* User + Logout */}
        <div className="px-4 py-4 border-t border-slate-100 shrink-0 bg-slate-50/60">
          <div className="flex items-center gap-3 px-1 mb-3">
            <div className="w-8 h-8 rounded-xl bg-slate-200/80 flex items-center justify-center text-xs font-bold text-slate-700 shrink-0 border border-white">
              {activeProfile?.name ? activeProfile.name.charAt(0).toUpperCase() : 'U'}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-slate-800 truncate">
                {activeProfile?.name || 'User'}
              </p>
              <p className="text-[11px] font-medium text-slate-500 truncate">
                {activeProfile?.email || `${activeRole}@cambus`}
              </p>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2.5 lg:py-2 rounded-xl text-xs font-bold text-slate-600 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </aside>
    </>
  );
}
