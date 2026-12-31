import { describe, expect, it } from 'vitest';
import { DEFAULT_CATEGORIES, DEFAULT_INCOME_CATEGORIES } from '../src/db/seed';
import { iconFor, splitLeadingIcon } from '../src/ui/glyphs';
import { LOOKS } from '../src/ui/look';
import { PEOPLE_COLORS, palettes, type Palette } from '../src/ui/palette';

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

type Key = keyof Palette;
// [foreground, background, minimum]: 4.5 for text, 3 for UI boundaries and large text.
const PAIRS: [Key, Key, number][] = [
  ...(['text', 'textMuted', 'primary', 'owed', 'owe', 'settled', 'danger', 'title'] as const).flatMap((fg) => (['bg', 'card', 'panel'] as const).map((bg): [Key, Key, number] => [fg, bg, 4.5])),
  ['text', 'chip', 4.5],
  ['textMuted', 'chip', 4.5],
  ['primary', 'chip', 4.5],
  ['text', 'chipActive', 4.5],
  ['textMuted', 'chipActive', 4.5],
  ['owed', 'chipActive', 3], // large: the picked tile in Balances
  ['owe', 'chipActive', 3],
  ['selText', 'selBg', 4.5], // selected chips, badges, index tabs
  ['primaryText', 'primary', 4.5],
  ['dangerText', 'danger', 4.5],
  ['headerText', 'header', 4.5],
  ['headerMuted', 'header', 4.5],
  ['tabText', 'tabBar', 4.5],
  ['inputBorder', 'bg', 3], // form-field outlines (WCAG 1.4.11)
  ['inputBorder', 'panel', 3],
];

describe.each(LOOKS.flatMap((look) => (['light', 'dark'] as const).map((scheme) => [look, scheme] as const)))('%s, %s: colours meet WCAG AA', (look, scheme) => {
  const p = palettes[look][scheme];
  it.each(PAIRS)('%s on %s ≥ %s:1', (fg, bg, min) => {
    expect(contrast(p[fg], p[bg])).toBeGreaterThanOrEqual(min);
  });
});

it('the active tab is readable: on the tab bar, or on the station’s yellow tile', () => {
  for (const look of LOOKS) for (const scheme of ['light', 'dark'] as const) expect(contrast(palettes[look][scheme].tabActive, look === 'station' ? '#FFD21C' : palettes[look][scheme].tabBar)).toBeGreaterThanOrEqual(4.5);
});

it('colours written straight into the designs are readable too', () => {
  const pairs: [string, string][] = [
    ...PEOPLE_COLORS.map((c): [string, string] => ['#FFFFFF', c]), // initials on faces
    ['#7D0B12', '#FFE9A8'], ['#5B0A10', '#FFE9A8'], // paper label
    ['#C9C6BA', '#131313'], ['#DEDBCF', '#131313'], ['#FF938B', '#131313'], ['#7FE3A4', '#131313'], ['#FFD21C', '#131313'], // station board
    ['#A32A12', '#FBDCD4'], ['#14613A', '#D3ECDC'], ['#FFB5A2', '#4A2018'], ['#8FE5B2', '#173B28'], // owe / owed blocks
    ['#FFFFFF', '#0A733A'], // seats
    ['#FFE3DD', '#8F0C14'], ['#FFDAD4', '#5C080D'], // index tabs
  ];
  for (const [fg, bg] of pairs) expect(contrast(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
});

it('icons stand in for the emoji the app stores, and leave people’s own emoji alone', () => {
  for (const c of [...DEFAULT_CATEGORIES, ...DEFAULT_INCOME_CATEGORIES]) expect(iconFor(c.icon), c.icon).not.toBeNull();
  expect(iconFor('🦄')).toBeNull();
  expect(splitLeadingIcon('🍽️ Food & Dining')).toEqual({ icon: 'fork-knife', rest: 'Food & Dining' });
  expect(splitLeadingIcon('🦄 Magic')).toBeNull();
  expect(splitLeadingIcon('Yesterday')).toBeNull();
});

describe('contrast()', () => {
  it('matches reference values', () => {
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#FFFFFF')).toBeCloseTo(4.48, 2);
  });
});
