// src/utils/theme.js
// Generates and applies a complete accessible tonal scale on CSS variables
// so tenant brand accent colors theme Tailwind v4 utilities (blue-*) & custom tokens live.

const DEFAULT_PRIMARY_HEX = '#2563eb';

const BLUE_TOKEN_KEYS = [
  '--color-blue-50',
  '--color-blue-100',
  '--color-blue-200',
  '--color-blue-300',
  '--color-blue-400',
  '--color-blue-500',
  '--color-blue-600',
  '--color-blue-700',
  '--color-blue-800',
  '--color-blue-900',
  '--color-primary',
  '--color-primary-hover',
  '--color-primary-light',
  '--color-primary-muted',
  '--border-focus',
  '--sidebar-accent',
  '--brand-primary',
  '--brand-on-primary'
];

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

function toHex(r, g, b) {
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

function mixRgb(rgb, targetRgb, weight) {
  return toHex(
    rgb.r * (1 - weight) + targetRgb.r * weight,
    rgb.g * (1 - weight) + targetRgb.g * weight,
    rgb.b * (1 - weight) + targetRgb.b * weight
  );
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

  if (!parsed || parsed.hex === DEFAULT_PRIMARY_HEX) {
    BLUE_TOKEN_KEYS.forEach((k) => root.style.removeProperty(k));
    root.style.setProperty('--brand-primary', DEFAULT_PRIMARY_HEX);
    root.style.setProperty('--brand-on-primary', '#ffffff');
    return;
  }

  const white = { r: 255, g: 255, b: 255 };
  const darkSlate = { r: 15, g: 23, b: 42 };

  const shade50 = mixRgb(parsed, white, 0.92);
  const shade100 = mixRgb(parsed, white, 0.84);
  const shade200 = mixRgb(parsed, white, 0.68);
  const shade300 = mixRgb(parsed, white, 0.48);
  const shade400 = mixRgb(parsed, white, 0.24);
  const shade500 = mixRgb(parsed, white, 0.08);
  const shade600 = parsed.hex;
  const shade700 = mixRgb(parsed, darkSlate, 0.18);
  const shade800 = mixRgb(parsed, darkSlate, 0.34);
  const shade900 = mixRgb(parsed, darkSlate, 0.52);

  // Use dark foreground when chosen primary color is very bright (e.g. yellow/pastel)
  const onPrimary = relativeLuminance(parsed) > 0.58 ? '#0f172a' : '#ffffff';

  root.style.setProperty('--color-blue-50', shade50);
  root.style.setProperty('--color-blue-100', shade100);
  root.style.setProperty('--color-blue-200', shade200);
  root.style.setProperty('--color-blue-300', shade300);
  root.style.setProperty('--color-blue-400', shade400);
  root.style.setProperty('--color-blue-500', shade500);
  root.style.setProperty('--color-blue-600', shade600);
  root.style.setProperty('--color-blue-700', shade700);
  root.style.setProperty('--color-blue-800', shade800);
  root.style.setProperty('--color-blue-900', shade900);

  root.style.setProperty('--color-primary', shade600);
  root.style.setProperty('--color-primary-hover', shade700);
  root.style.setProperty('--color-primary-light', shade50);
  root.style.setProperty('--color-primary-muted', shade100);
  root.style.setProperty('--border-focus', shade600);
  root.style.setProperty('--sidebar-accent', shade600);
  root.style.setProperty('--brand-primary', shade600);
  root.style.setProperty('--brand-on-primary', onPrimary);
}
