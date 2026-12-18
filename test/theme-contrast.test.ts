import { describe, expect, it } from 'vitest';
import { palette } from '../src/ui/palette';

/** WCAG 2.x relative luminance and contrast ratio for #RRGGBB. */
function luminance(hex: string): number {
  const c = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

type Key = keyof typeof palette.light;
// [foreground, background, minimum]: 4.5 for text, 3 for UI boundaries and large text.
const PAIRS: [Key, Key, number][] = [
  ['text', 'bg', 4.5],
  ['text', 'card', 4.5],
  ['text', 'chip', 4.5],
  ['text', 'chipActive', 4.5],
  ['textMuted', 'bg', 4.5],
  ['textMuted', 'card', 4.5],
  ['textMuted', 'chip', 4.5],
  ['textMuted', 'chipActive', 4.5],
  ['primary', 'bg', 4.5], // links and ghost buttons
  ['primary', 'card', 4.5],
  ['primaryText', 'primary', 4.5], // primary buttons
  ['dangerText', 'danger', 4.5], // danger buttons
  ['owed', 'card', 4.5],
  ['owe', 'card', 4.5],
  ['owed', 'bg', 4.5],
  ['owe', 'bg', 4.5],
  ['settled', 'card', 4.5],
  ['danger', 'card', 4.5],
  ['danger', 'bg', 4.5],
  ['inputBorder', 'card', 3], // form-field outlines (WCAG 1.4.11)
  ['inputBorder', 'bg', 3],
  ['primary', 'chip', 3], // selected-chip outline
];

describe.each(['light', 'dark'] as const)('%s palette meets WCAG AA', (scheme) => {
  const p = palette[scheme];
  it.each(PAIRS)('%s on %s ≥ %s:1', (fg, bg, min) => {
    expect(contrast(p[fg], p[bg])).toBeGreaterThanOrEqual(min);
  });
});

describe('contrast()', () => {
  it('matches reference values', () => {
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#FFFFFF')).toBeCloseTo(4.48, 2);
  });
});
