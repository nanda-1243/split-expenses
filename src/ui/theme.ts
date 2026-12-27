import { useSyncExternalStore } from 'react';
import { useColorScheme, type TextStyle } from 'react-native';
import { DEFAULT_LOOK, getLook, subscribeLook, type Look } from './look';
import { CHART_COLORS, palettes, type Palette } from './palette';

export type { Look } from './look';
export type Variant = 'hero' | 'h1' | 'h2' | 'h3' | 'body' | 'small' | 'caption';
type Weight = 'regular' | 'semibold' | 'bold';

export interface Theme extends Palette {
  look: Look;
  dark: boolean;
  /** Text styles. Fonts are separate files per weight, so styles carry a family and no fontWeight. */
  type: Record<Variant, TextStyle>;
  face: Record<Weight, string>;
  /** Headline face, for numbers and titles set by hand. */
  display: string;
  radius: { sm: number; md: number; lg: number; pill: number };
  chart: readonly string[];
  /** Thickness of rules between rows; 0 = none. */
  rule: number;
  statusBar: 'light' | 'dark';
}

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
/** Digits that line up in columns. */
export const font = { money: { fontVariant: ['tabular-nums' as const] } };

const LOOKS: Record<Look, Pick<Theme, 'type' | 'face' | 'display' | 'radius' | 'rule'>> = {
  bahi: {
    face: { regular: 'Mukta-Regular', semibold: 'Mukta-SemiBold', bold: 'Mukta-Bold' },
    display: 'RozhaOne-Regular',
    type: {
      hero: { fontFamily: 'RozhaOne-Regular', fontSize: 50, lineHeight: 60 },
      h1: { fontFamily: 'RozhaOne-Regular', fontSize: 30, lineHeight: 38 },
      h2: { fontFamily: 'RozhaOne-Regular', fontSize: 21, lineHeight: 28 },
      h3: { fontFamily: 'Mukta-SemiBold', fontSize: 16.5, lineHeight: 23 },
      body: { fontFamily: 'Mukta-Regular', fontSize: 16, lineHeight: 23 },
      small: { fontFamily: 'Mukta-Regular', fontSize: 14, lineHeight: 20 },
      caption: { fontFamily: 'Mukta-SemiBold', fontSize: 13, lineHeight: 18 },
    },
    radius: { sm: 3, md: 4, lg: 5, pill: 5 },
    rule: 1,
  },
  station: {
    face: { regular: 'AnekLatin-Medium', semibold: 'AnekLatin-Bold', bold: 'AnekLatin-Bold' },
    display: 'AnekLatinCondensed-ExtraBold',
    type: {
      hero: { fontFamily: 'AnekLatinCondensed-ExtraBold', fontSize: 92, lineHeight: 96 },
      h1: { fontFamily: 'AnekLatinCondensed-ExtraBold', fontSize: 38, lineHeight: 44 },
      h2: { fontFamily: 'AnekLatinCondensed-Bold', fontSize: 25, lineHeight: 31 },
      h3: { fontFamily: 'AnekLatin-Bold', fontSize: 16.5, lineHeight: 22 },
      body: { fontFamily: 'AnekLatin-Medium', fontSize: 16, lineHeight: 22 },
      small: { fontFamily: 'AnekLatin-Medium', fontSize: 14.5, lineHeight: 20 },
      caption: { fontFamily: 'AnekLatin-Bold', fontSize: 13, lineHeight: 18 },
    },
    radius: { sm: 5, md: 7, lg: 8, pill: 7 },
    rule: 1.5,
  },
  faces: {
    face: { regular: 'FamiljenGrotesk-Regular', semibold: 'FamiljenGrotesk-SemiBold', bold: 'FamiljenGrotesk-Bold' },
    display: 'FamiljenGrotesk-Bold',
    type: {
      hero: { fontFamily: 'FamiljenGrotesk-Bold', fontSize: 70, lineHeight: 78, letterSpacing: -2.6 },
      h1: { fontFamily: 'FamiljenGrotesk-Bold', fontSize: 33, lineHeight: 40, letterSpacing: -0.7 },
      h2: { fontFamily: 'FamiljenGrotesk-Bold', fontSize: 21, lineHeight: 27, letterSpacing: -0.2 },
      h3: { fontFamily: 'FamiljenGrotesk-SemiBold', fontSize: 16.5, lineHeight: 22 },
      body: { fontFamily: 'FamiljenGrotesk-Regular', fontSize: 16, lineHeight: 22 },
      small: { fontFamily: 'FamiljenGrotesk-Regular', fontSize: 14.5, lineHeight: 20 },
      caption: { fontFamily: 'FamiljenGrotesk-SemiBold', fontSize: 13, lineHeight: 18 },
    },
    radius: { sm: 9, md: 14, lg: 20, pill: 999 },
    rule: 0,
  },
};

const cache = new Map<string, Theme>();
export function themeFor(look: Look, dark: boolean): Theme {
  const key = `${look}:${dark}`;
  let t = cache.get(key);
  if (!t) {
    t = { look, dark, ...palettes[look][dark ? 'dark' : 'light'], ...LOOKS[look], chart: CHART_COLORS[look][dark ? 'dark' : 'light'], statusBar: look === 'bahi' ? 'light' : look === 'station' ? 'dark' : dark ? 'light' : 'dark' };
    cache.set(key, t);
  }
  return t;
}

export function useTheme(): Theme {
  const look = useSyncExternalStore(subscribeLook, getLook, () => DEFAULT_LOOK);
  return themeFor(look, useColorScheme() === 'dark');
}

/** Turns an inline fontWeight into the matching font file (one file per weight). */
export function resolveWeight(t: Theme, weight: TextStyle['fontWeight']): string | undefined {
  if (weight === undefined || weight === null) return undefined;
  const w = weight === 'bold' ? 700 : weight === 'normal' ? 400 : Number(weight);
  return w >= 700 ? t.face.bold : w >= 550 ? t.face.semibold : t.face.regular;
}
