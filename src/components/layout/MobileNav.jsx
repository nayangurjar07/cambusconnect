// src/components/layout/MobileNav.jsx
import React, { useState, useEffect } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { LayoutGrid, X, LogOut, ChevronRight } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTenant } from '../../contexts/TenantContext';
import { getBottomTabsForRole, getNavGroupsForRole } from '../../config/navigation';
import { PRIMARY_TENANT_SLUG } from '../../config/firebase';

export function MobileNav() {
  const { role: campusRole, profile: campusProfile, logout, ownerRole, ownerProfile, ownerLogout } = useAuth();
  const { tenantKey } = useTenant();
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  const isOwnerRoute = location.pathname.startsWith('/owner');
  const role = isOwnerRoute ? ownerRole : campusRole;
  const profile = isOwnerRoute ? ownerProfile : campusProfile;

  const navItems = getBottomTabsForRole(role);
  const navGroups = getNavGroupsForRole(role);

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  if (navItems.length === 0) return null;

  const isMenuRouteActive = !navItems.some((item) =>
    item.end ? location.pathname === item.path : location.pathname.startsWith(item.path)
  );

  const handleSignOut = async () => {
    setMenuOpen(false);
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

  return (
    <>
      {menuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end">
          <div
            onClick={() => setMenuOpen(false)}
            className="fixed inset-0 bg-slate-900/45 backdrop-blur-xs"
          />
          <div className="relative bg-white rounded-t-3xl border-t border-slate-200 shadow-2xl max-h-[82vh] flex flex-col animate-sheet-up pb-[max(1rem,env(safe-area-inset-bottom))]">
            <div className="flex justify-center pt-2.5 pb-1 shrink-0">
              <span className="w-10 h-1 rounded-full bg-slate-300" />
            </div>

            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 truncate">All Features</h3>
                <p className="text-[11px] text-slate-500 truncate font-medium">
                  {profile?.name || profile?.email || 'Campus Transit Portal'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label="Close menu"
                className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto px-4 py-3 space-y-4">
              {navGroups.map((group) => (
                <div key={group.label}>
                  <div className="px-1 mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {group.label}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active = item.end
                        ? location.pathname === item.path
                        : location.pathname.startsWith(item.path);
                      return (
                        <button
                          key={item.path}
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            navigate(item.path);
                          }}
                          className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-blue-50 text-blue-700 font-bold border border-blue-200/70'
                              : 'bg-slate-50/70 hover:bg-slate-100 text-slate-700 font-semibold border border-slate-200/60'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-600' : 'text-slate-500'}`} />
                            <span className="text-xs truncate">{item.label}</span>
                          </div>
                          <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              <button
                type="button"
                onClick={handleSignOut}
                className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <nav className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-lg border-t border-slate-200/80 px-1.5 sm:px-3 py-1 pb-[max(0.4rem,env(safe-area-inset-bottom))] flex items-center justify-between gap-1 lg:hidden shadow-[0_-4px_25px_rgba(0,0,0,0.04)] select-none">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.path}
              to={item.path}
              end={Boolean(item.end)}
              className={({ isActive }) => `
                flex-1 min-w-0 flex flex-col items-center justify-center py-1.5 px-1 rounded-xl text-[10px] font-semibold transition-all active:scale-95 touch-manipulation
                ${isActive && !menuOpen
                  ? 'text-blue-600 bg-blue-50/90 font-bold shadow-2xs'
                  : 'text-slate-500 hover:text-slate-800'
                }
              `}
            >
              <Icon className="w-5 h-5 mb-0.5 shrink-0" />
              <span className="truncate w-full text-center leading-tight">{item.label}</span>
            </NavLink>
          );
        })}

        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          className={`
            flex-1 min-w-0 flex flex-col items-center justify-center py-1.5 px-1 rounded-xl text-[10px] font-semibold transition-all active:scale-95 touch-manipulation cursor-pointer
            ${menuOpen || isMenuRouteActive
              ? 'text-blue-600 bg-blue-50/90 font-bold shadow-2xs'
              : 'text-slate-500 hover:text-slate-800'
            }
          `}
        >
          <LayoutGrid className="w-5 h-5 mb-0.5 shrink-0" />
          <span className="truncate w-full text-center leading-tight">Menu</span>
        </button>
      </nav>
    </>
  );
}
