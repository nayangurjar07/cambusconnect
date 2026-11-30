// src/config/navigation.js
import {
  LayoutDashboard,
  Bus,
  Route as RouteIcon,
  Users,
  Clock,
  Briefcase,
  Bell,
  LifeBuoy,
  Settings,
  Building2,
  Map,
  QrCode,
  Search,
  Package,
  Radio,
} from 'lucide-react';

export function getHomePathForRole(role) {
  switch (role) {
    case 'student':
      return '/student/home';
    case 'driver':
    case 'conductor':
      return '/driver/dashboard';
    case 'admin':
      return '/admin/dashboard';
    case 'owner':
    case 'superadmin':
      return '/owner/dashboard';
    default:
      return '/login';
  }
}

export function getNavGroupsForRole(role) {
  switch (role) {
    case 'student':
      return [
        {
          label: 'Main',
          items: [
            { label: 'Dashboard', path: '/student/home', icon: LayoutDashboard, end: true },
            { label: 'Live Tracking', path: '/student/track', icon: Map },
            { label: 'Bus Pass', path: '/student/bus-pass', icon: QrCode },
            { label: 'Search Routes', path: '/student/search', icon: Search },
          ],
        },
        {
          label: 'Services',
          items: [
            { label: 'Notifications', path: '/student/notifications', icon: Bell },
            { label: 'Lost & Found', path: '/student/lost-found', icon: Package },
            { label: 'Support', path: '/student/support', icon: LifeBuoy },
            { label: 'Profile', path: '/student/profile', icon: Settings },
          ],
        },
      ];

    case 'driver':
    case 'conductor':
      return [
        {
          label: 'Operations',
          items: [
            { label: 'Dashboard', path: '/driver/dashboard', icon: LayoutDashboard, end: true },
            { label: 'Scan Pass', path: '/driver/scan-pass', icon: QrCode },
            { label: 'Schedule', path: '/driver/schedule', icon: Clock },
          ],
        },
        {
          label: 'Communication',
          items: [
            { label: 'Alerts', path: '/driver/alerts', icon: Bell },
            { label: 'Support', path: '/driver/support', icon: LifeBuoy },
          ],
        },
      ];

    case 'admin':
      return [
        {
          label: 'Overview',
          items: [
            { label: 'Dashboard', path: '/admin/dashboard', icon: LayoutDashboard, end: true },
            { label: 'Fleet Tracking', path: '/admin/track', icon: Map },
          ],
        },
        {
          label: 'Management',
          items: [
            { label: 'Buses', path: '/admin/buses', icon: Bus },
            { label: 'Routes', path: '/admin/routes', icon: RouteIcon },
            { label: 'Students', path: '/admin/students', icon: Users },
            { label: 'Staff', path: '/admin/staff', icon: Briefcase },
            { label: 'Shifts', path: '/admin/shifts', icon: Clock },
          ],
        },
        {
          label: 'Operations',
          items: [
            { label: 'Scan Pass', path: '/admin/scan-pass', icon: QrCode },
            { label: 'Notifications', path: '/admin/notifications', icon: Bell },
            { label: 'Help Desk', path: '/admin/helpdesk', icon: LifeBuoy },
          ],
        },
        {
          label: 'System',
          items: [
            { label: 'Settings', path: '/admin/settings', icon: Settings },
          ],
        },
      ];

    case 'owner':
    case 'superadmin':
      return [
        {
          label: 'Platform',
          items: [
            { label: 'Dashboard', path: '/owner/dashboard', icon: LayoutDashboard, end: true },
            { label: 'Tenants', path: '/owner/tenants', icon: Building2 },
            { label: 'Fleet Overview', path: '/admin/track', icon: Map },
            { label: 'Settings', path: '/owner/settings', icon: Settings },
          ],
        },
      ];

    default:
      return [];
  }
}

export function getBottomTabsForRole(role) {
  switch (role) {
    case 'student':
      return [
        { label: 'Home', path: '/student/home', icon: LayoutDashboard, end: true },
        { label: 'Track', path: '/student/track', icon: Map },
        { label: 'Pass', path: '/student/bus-pass', icon: QrCode },
        { label: 'Routes', path: '/student/search', icon: Search },
      ];
    case 'driver':
    case 'conductor':
      return [
        { label: 'Duty', path: '/driver/dashboard', icon: LayoutDashboard, end: true },
        { label: 'Scan', path: '/driver/scan-pass', icon: QrCode },
        { label: 'Schedule', path: '/driver/schedule', icon: Clock },
        { label: 'Alerts', path: '/driver/alerts', icon: Bell },
      ];
    case 'admin':
      return [
        { label: 'Dashboard', path: '/admin/dashboard', icon: LayoutDashboard, end: true },
        { label: 'Tracking', path: '/admin/track', icon: Map },
        { label: 'Scan', path: '/admin/scan-pass', icon: QrCode },
        { label: 'Students', path: '/admin/students', icon: Users },
      ];
    case 'owner':
    case 'superadmin':
      return [
        { label: 'Platform', path: '/owner/dashboard', icon: LayoutDashboard, end: true },
        { label: 'Tenants', path: '/owner/tenants', icon: Building2 },
        { label: 'Fleet', path: '/admin/track', icon: Map },
        { label: 'Settings', path: '/owner/settings', icon: Settings },
      ];
    default:
      return [];
  }
}

export function getPageMetaForPath(role, pathname = '') {
  const normalizedPath = pathname.startsWith('/conductor')
    ? pathname.replace('/conductor', '/driver')
    : pathname;

  const homePath = getHomePathForRole(role);
  const groups = getNavGroupsForRole(role);

  for (const group of groups) {
    for (const item of group.items) {
      if (item.end ? normalizedPath === item.path : normalizedPath.startsWith(item.path)) {
        return {
          title: item.label,
          group: group.label,
          path: item.path,
          isRoot: normalizedPath === homePath,
        };
      }
    }
  }

  return {
    title: 'Cambus Connect',
    group: 'Portal',
    path: homePath,
    isRoot: normalizedPath === homePath,
  };
}
