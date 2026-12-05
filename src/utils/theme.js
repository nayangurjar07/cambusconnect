// src/utils/theme.js
// Keeps fixed Enterprise Transit Blue (#1E40AF / #2563EB) intact across all Tailwind utilities.
// Applies only a subtle Owner-configured accent variable (--brand-primary) in Admin/Driver chrome.

export const DEFAULT_BRAND_BLUE = '#2563eb';

function parseHex(hex) {
  const normalized = String(hex || '').trim().replace(/^#/, '');
  if (!/^[0-9A-Fa-f]{6}$/.test(normalized)) return null;
  return {
    r: parseInt(normalized.slice(0, 2), 16),
    g: parseInt(normalized.slice(2, 4), 16),
    b: parseInt(normalized.slice(4, 6), 16),
    hex: `#${normalized.toLowerCase()}`
  };
}

function relativeLuminance({ r, g, b }) {
  const channel = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function applyBrandThemeColor(rawHex) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const parsed = parseHex(rawHex);

  if (!parsed || parsed.hex === DEFAULT_BRAND_BLUE) {
    root.style.setProperty('--brand-primary', DEFAULT_BRAND_BLUE);
    root.style.setProperty('--brand-on-primary', '#ffffff');
    return;
  }

  const onPrimary = relativeLuminance(parsed) > 0.58 ? '#0f172a' : '#ffffff';
  root.style.setProperty('--brand-primary', parsed.hex);
  root.style.setProperty('--brand-on-primary', onPrimary);
}
