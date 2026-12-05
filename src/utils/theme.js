// src/utils/theme.js
// Keeps fixed Enterprise Transit Blue (#2563EB) consistent across all tenants and portals.

export const DEFAULT_BRAND_BLUE = '#2563eb';

export function applyBrandThemeColor() {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--brand-primary', DEFAULT_BRAND_BLUE);
  root.style.setProperty('--brand-on-primary', '#ffffff');
}
