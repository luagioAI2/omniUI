import { defineTokens } from '@omniui/core';

/**
 * App-level tokens.
 *
 * The framework ships a neutral base palette; this is where a product brands
 * it. Nothing here is a pixel — the renderer turns these into platform units.
 */
export const tokens = defineTokens({
  color: {
    accent: { light: '#4C5BFF', dark: '#7C88FF' },
    'accent-soft': { light: 'rgba(76,91,255,0.10)', dark: 'rgba(124,136,255,0.16)' },
    'accent-deep': { light: '#2B37C9', dark: '#9AA4FF' },
    price: { light: '#FF4D57', dark: '#FF7A80' },
    'bg-page': { light: '#F4F5FA', dark: '#0B0C10' },
    'bg-surface': { light: '#FFFFFF', dark: '#17181D' },
    'bg-scrim': { light: 'rgba(8,10,24,0.42)', dark: 'rgba(4,5,12,0.55)' },
    'fill-secondary': { light: '#EEF0F7', dark: '#24262E' },
    'fill-field': { light: '#F2F3F9', dark: '#1E2027' },
    'text-primary': { light: '#111322', dark: '#F2F3FA' },
    'text-secondary': { light: '#6B6F85', dark: '#9BA0B8' },
    'text-tertiary': { light: '#9A9EB4', dark: '#6D7288' },
  },
  size: {
    'size-hero': 232,
    'size-banner': 148,
    'size-thumb': 84,
    'size-row-product': 106,
    'size-chip': 34,
    'size-tab': 56,
  },
  font: {
    'price-tag': { size: 17, weight: 700, lineHeight: 22, tracking: -0.2 },
  },
  radius: {
    'radius-banner': 18,
  },
});
