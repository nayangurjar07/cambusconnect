// src/components/layout/Topbar.jsx
import React, { useState, useRef, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import {
  Menu, Bell, Building2, ChevronDown, Check, User, ArrowLeft,
  Settings, LogOut, QrCode, Bus, Shield, ExternalLink, LayoutGrid
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTenant } from '../../contexts/TenantContext';
import { useToast } from '../../contexts/ToastContext';
import { subscribeToNotifications } from '../../services/communications';
import { getPageMetaForPath, getNavGroupsForRole, getHomePathForRole } from '../../config/navigation';
import { PRIMARY_TENANT_SLUG } from '../../config/firebase';

export function Topbar({ onOpenSidebar }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { role: campusRole, profile: campusProfile, logout, ownerRole, ownerProfile, ownerLogout } = useAuth();
  const isOwnerRoute = location.pathname.startsWith('/owner');
  const role = isOwnerRoute ? ownerRole : campusRole;
  const profile = isOwnerRoute ? ownerProfile : campusProfile;
  const { tenant, tenantKey, changeTenant, allTenants } = useTenant();
  const { showSuccess } = useToast();

  // Dropdown states
  const [showNavDropdown, setShowNavDropdown] = useState(false);
  const [showTenantDropdown, setShowTenantDropdown] = useState(false);
  const [showNotificationDropdown, setShowNotificationDropdown] = useState(false);
  const [showProfileDropdown, setShowProfileDropdown] = useState(false);
  const [notifications, setNotifications] = useState([]);

  // Refs for outside click closing
  const navDropdownRef = useRef(null);
  const tenantDropdownRef = useRef(null);
  const notificationDropdownRef = useRef(null);
  const profileDropdownRef = useRef(null);

  const pageMeta = getPageMetaForPath(role, location.pathname);
  const navGroups = getNavGroupsForRole(role);
  const homePath = getHomePathForRole(role);

  const closeAllDropdowns = () => {
    setShowNavDropdown(false);
    setShowTenantDropdown(false);
    setShowNotificationDropdown(false);
    setShowProfileDropdown(false);
  };

  useEffect(() => {
    closeAllDropdowns();
  }, [location.pathname]);

  // Subscribe to notifications only in campus portals (not in isolated Owner Control Plane)
  useEffect(() => {
    if (isOwnerRoute || !campusProfile) {
      setNotifications([]);
      return () => {};
    }
    const unsub = subscribeToNotifications((list) => {
      setNotifications(list.slice(0, 6));
    });
    return () => unsub();
  }, [isOwnerRoute, campusProfile, tenantKey]);

  // Close dropdowns on outside click
  useEffect(() => {
    const handler = (e) => {
      if (navDropdownRef.current && !navDropdownRef.current.contains(e.target)) {
        setShowNavDropdown(false);
      }
      if (tenantDropdownRef.current && !tenantDropdownRef.current.contains(e.target)) {
        setShowTenantDropdown(false);
      }
      if (notificationDropdownRef.current && !notificationDropdownRef.current.contains(e.target)) {
        setShowNotificationDropdown(false);
      }
      if (profileDropdownRef.current && !profileDropdownRef.current.contains(e.target)) {
        setShowProfileDropdown(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const handleSignOut = async () => {
    closeAllDropdowns();
    if (isOwnerRoute) {
      await ownerLogout();
      showSuccess("Signed out of Owner Console");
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
    showSuccess("Signed out successfully");
    const loginDest =
      returnSlug && returnSlug !== 'default' && returnSlug !== PRIMARY_TENANT_SLUG
        ? `/login?tenant=${encodeURIComponent(returnSlug)}`
        : '/login';
    window.location.replace(loginDest);
  };

  const getNotificationLink = () => {
    if (role === 'admin') return '/admin/notifications';
    if (role === 'student') return '/student/notifications';
    if (role === 'driver' || role === 'conductor') return '/driver/alerts';
    return '/admin/notifications';
  };

  const getRoleLabel = () => {
    switch (role) {
      case 'student': return 'Student';
      case 'driver':
      case 'conductor': return 'Driver Staff';
      case 'admin': return 'Campus Admin';
      case 'owner':
      case 'superadmin': return 'Platform Owner';
      default: return 'User';
    }
  };

  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate(homePath);
    }
  };

  const isOwner = role === 'owner' || role === 'superadmin';
  const isDriver = role === 'driver' || role === 'conductor';

  return (
    <header className="sticky top-0 z-30 h-14 sm:h-16 glass-nav px-3 sm:px-6 flex items-center justify-between gap-2 shrink-0 shadow-sm shadow-blue-900/5">
      {/* Left: Mobile Sidebar Toggle + Contextual Back + Quick Page Switcher */}
      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
        <button
          type="button"
          onClick={onOpenSidebar}
          className="w-9 h-9 sm:w-10 sm:h-10 -ml-1 rounded-xl sm:rounded-2xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center transition-colors lg:hidden shrink-0 active:scale-95 cursor-pointer"
          aria-label="Open sidebar"
        >
          <Menu className="w-5 h-5" />
        </button>

        {!pageMeta.isRoot && (
          <button
            type="button"
            onClick={handleBack}
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center transition-colors shrink-0 active:scale-95 cursor-pointer"
            aria-label="Go back"
            title="Go back"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
        )}

        <div className="relative min-w-0 lg:hidden" ref={navDropdownRef}>
          <button
            type="button"
            onClick={() => {
              const next = !showNavDropdown;
              closeAllDropdowns();
              setShowNavDropdown(next);
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl hover:bg-slate-100 text-slate-800 transition-colors min-w-0 max-w-full cursor-pointer"
          >
            <span className="text-xs sm:text-sm font-bold truncate">{pageMeta.title}</span>
            {navGroups.length > 0 && (
              <ChevronDown className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${showNavDropdown ? 'rotate-180' : ''}`} />
            )}
          </button>

          {showNavDropdown && navGroups.length > 0 && (
            <div className="fixed inset-x-3 top-16 sm:inset-x-auto sm:left-0 sm:top-full sm:mt-2 sm:w-72 bg-white border border-slate-200 rounded-2xl shadow-xl z-50 overflow-hidden max-h-[75vh] overflow-y-auto p-2 space-y-2">
              {navGroups.map((group) => (
                <div key={group.label}>
                  <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {group.label}
                  </div>
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const Icon = item.icon || LayoutGrid;
                      const active = item.end
                        ? location.pathname === item.path
                        : location.pathname.startsWith(item.path);
                      return (
                        <button
                          key={item.path}
                          type="button"
                          onClick={() => {
                            setShowNavDropdown(false);
                            navigate(item.path);
                          }}
                          className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs transition-colors text-left cursor-pointer ${
                            active
                              ? 'bg-blue-50 text-blue-700 font-bold'
                              : 'text-slate-700 hover:bg-slate-50 font-medium'
                          }`}
                        >
                          <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-blue-600' : 'text-slate-400'}`} />
                          <span className="truncate">{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right Controls */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
        {/* Campus Context Display */}
        {isOwner ? (
          <div className="relative" ref={tenantDropdownRef}>
            <button
              type="button"
              onClick={() => {
                const next = !showTenantDropdown;
                closeAllDropdowns();
                setShowTenantDropdown(next);
              }}
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full border border-blue-200 bg-blue-50/80 hover:bg-blue-100 transition-colors text-xs font-bold text-blue-700 active:scale-95 cursor-pointer"
              title="Preview institute branding & switch active campus context"
            >
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0 border border-white shadow-2xs"
                style={{ backgroundColor: tenant.branding?.colors?.primary || '#2563eb' }}
              />
              <span className="max-w-[70px] sm:max-w-[140px] truncate">{tenant.branding?.shortName || "Campus"}</span>
              <ChevronDown className="w-3 h-3 text-blue-500 shrink-0" />
            </button>

            {showTenantDropdown && (
              <div className="fixed inset-x-3 top-16 sm:inset-x-auto sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:w-64 bg-white border border-slate-200 rounded-2xl shadow-xl py-1.5 z-50 overflow-hidden max-h-[75vh] overflow-y-auto">
                <div className="px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Preview Campus Theme &amp; Context
                </div>
                {Object.entries(allTenants).map(([key, item]) => {
                    const isSelected = key === tenantKey;
                    const swatch = item.branding?.colors?.primary || '#2563eb';
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          changeTenant(key);
                          setShowTenantDropdown(false);
                        }}
                        className={`w-full text-left px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          isSelected ? 'bg-blue-50 text-blue-700 font-bold' : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-3 h-3 rounded-full shrink-0 border border-slate-200"
                            style={{ backgroundColor: swatch }}
                          />
                          <div className="min-w-0">
                            <div className="font-bold truncate">{item.branding?.shortName || key}</div>
                            <div className="text-[11px] text-slate-400 truncate">{item.branding?.name || item.name}</div>
                          </div>
                        </div>
                        {isSelected && <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                      </button>
                    );
                  })}
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full border border-slate-200/80 bg-slate-50/80 text-xs font-semibold text-slate-700 shadow-2xs">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{
                backgroundColor: role === 'student' ? '#2563eb' : (tenant.branding?.colors?.primary || '#2563eb')
              }}
            />
            <span className="max-w-[70px] sm:max-w-[140px] truncate">{tenant.branding?.shortName || "Campus"}</span>
          </div>
        )}

        {/* ─── NOTIFICATION BELL & DROPDOWN (Campus portals only) ─── */}
        {!isOwnerRoute && (
        <div className="relative" ref={notificationDropdownRef}>
          <button
            type="button"
            onClick={() => {
              const next = !showNotificationDropdown;
              closeAllDropdowns();
              setShowNotificationDropdown(next);
            }}
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center transition-all active:scale-95 cursor-pointer relative shrink-0"
            aria-label="Notifications"
          >
            <Bell className="w-4 h-4" />
            {notifications.length > 0 && (
              <span className="absolute top-2 right-2 w-2.5 h-2.5 bg-rose-500 rounded-full ring-2 ring-white animate-pulse" />
            )}
          </button>

          {showNotificationDropdown && (
            <div className="fixed inset-x-3 top-16 sm:inset-x-auto sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:w-96 bg-white border border-slate-200 rounded-2xl sm:rounded-3xl shadow-xl z-50 overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-slate-900 truncate">Notifications &amp; Alerts</h4>
                  <span className="text-[11px] text-slate-400 font-medium block truncate">Real-time route advisories</span>
                </div>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-100 shrink-0">
                  {notifications.length} New
                </span>
              </div>

              <div className="max-h-[55vh] sm:max-h-[320px] overflow-y-auto divide-y divide-slate-100 p-1">
                {notifications.map((n) => (
                  <div key={n.id} className="p-3 hover:bg-slate-50 rounded-xl sm:rounded-2xl transition-colors">
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-bold text-xs text-slate-900 leading-snug min-w-0">{n.title}</div>
                      <span className="text-[10px] text-slate-400 shrink-0 font-medium">{n.dateFormatted}</span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1 line-clamp-2 leading-relaxed">{n.message}</p>
                  </div>
                ))}

                {notifications.length === 0 && (
                  <div className="py-10 text-center text-xs text-slate-400 font-medium">
                    <Bell className="w-7 h-7 text-slate-300 mx-auto mb-2" />
                    No active notifications or alerts.
                  </div>
                )}
              </div>

              <div className="p-3 bg-slate-50 border-t border-slate-100 text-center">
                <Link
                  to={getNotificationLink()}
                  onClick={() => setShowNotificationDropdown(false)}
                  className="text-xs font-bold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1"
                >
                  <span>View All Alerts</span>
                  <ExternalLink className="w-3 h-3" />
                </Link>
              </div>
            </div>
          )}
        </div>
        )}

        {/* ─── USER PROFILE AVATAR & DROPDOWN ─── */}
        <div className="relative" ref={profileDropdownRef}>
          <button
            type="button"
            onClick={() => {
              const next = !showProfileDropdown;
              closeAllDropdowns();
              setShowProfileDropdown(next);
            }}
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-blue-50 text-blue-700 border-2 border-blue-200 font-bold text-xs flex items-center justify-center shadow-2xs hover:scale-105 active:scale-95 transition-all cursor-pointer shrink-0"
            aria-label="User profile menu"
          >
            {profile?.name ? profile.name.charAt(0).toUpperCase() : 'U'}
          </button>

          {showProfileDropdown && (
            <div className="fixed inset-x-3 top-16 sm:inset-x-auto sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:w-72 bg-white border border-slate-200 rounded-2xl sm:rounded-3xl shadow-xl p-4 z-50 space-y-3 max-h-[80vh] overflow-y-auto">
              {/* User Identity Banner */}
              <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
                <div className="w-11 h-11 rounded-2xl bg-blue-600 text-white font-bold text-base flex items-center justify-center shadow-xs shrink-0">
                  {profile?.name ? profile.name.charAt(0).toUpperCase() : 'U'}
                </div>
                <div className="min-w-0 flex-1">
                  <h4 className="text-sm font-bold text-slate-900 truncate leading-tight">
                    {profile?.name || "Campus User"}
                  </h4>
                  <p className="text-[11px] text-slate-400 truncate mt-0.5 font-medium">
                    {profile?.email || "user@campus.edu"}
                  </p>
                  <span className="inline-block mt-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-100">
                    {getRoleLabel()}
                  </span>
                </div>
              </div>

              {/* Campus Affiliation Info */}
              <div className="p-2.5 rounded-2xl bg-slate-50 border border-slate-100 text-xs">
                <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">Institution</span>
                <span className="font-bold text-slate-800 block mt-0.5 truncate">
                  {tenant.branding?.name || "Campus Network"}
                </span>
              </div>

              {/* Navigation Actions */}
              <div className="space-y-1 text-xs font-semibold text-slate-700">
                {role === 'admin' && (
                  <Link
                    to="/admin/settings"
                    onClick={() => setShowProfileDropdown(false)}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-slate-100 transition-colors text-slate-700 no-underline cursor-pointer"
                  >
                    <Settings className="w-4 h-4 text-slate-500 shrink-0" />
                    <span className="truncate">Campus System Settings</span>
                  </Link>
                )}

                {role === 'student' && (
                  <>
                    <Link
                      to="/student/bus-pass"
                      onClick={() => setShowProfileDropdown(false)}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-slate-100 transition-colors text-slate-700 no-underline cursor-pointer"
                    >
                      <QrCode className="w-4 h-4 text-blue-600 shrink-0" />
                      <span className="truncate">My Digital Bus Pass</span>
                    </Link>
                    <Link
                      to="/student/profile"
                      onClick={() => setShowProfileDropdown(false)}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-slate-100 transition-colors text-slate-700 no-underline cursor-pointer"
                    >
                      <User className="w-4 h-4 text-slate-500 shrink-0" />
                      <span className="truncate">Student Profile</span>
                    </Link>
                  </>
                )}

                {isDriver && (
                  <Link
                    to="/driver/dashboard"
                    onClick={() => setShowProfileDropdown(false)}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-slate-100 transition-colors text-slate-700 no-underline cursor-pointer"
                  >
                    <Bus className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="truncate">Driver Duty Console</span>
                  </Link>
                )}

                {isOwner && (
                  <Link
                    to="/owner/dashboard"
                    onClick={() => setShowProfileDropdown(false)}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-slate-100 transition-colors text-slate-700 no-underline cursor-pointer"
                  >
                    <Shield className="w-4 h-4 text-indigo-600 shrink-0" />
                    <span className="truncate">Platform Admin Console</span>
                  </Link>
                )}
              </div>

              {/* Sign Out Button */}
              <div className="pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-2xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs transition-colors cursor-pointer active:scale-95"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
