import { useSyncExternalStore } from 'react';
import { useColorScheme, type TextStyle } from 'react-native';
import { DEFAULT_LOOK, getLook, subscribeLook, type Look } from './look';
import { CHART_COLORS, palettes, type Palette } from './palette';

export type { Look } from './look';
export type Variant = 'hero' | 'h1' | 'h2' | 'h3' | 'body' | 'small' | 'caption';
type Weight = 'regular' | 'semibold' | 'bold';

/**
 * How a look draws the shared parts. A new look answers these questions; the few parts with a drawing of
 * their own per look are listed in docs/13-looks.md, and TypeScript asks for each of them.
 */
export interface Form {
  /** Everyone has a colour of their own (faces, payers, cost bars). */
  people: boolean;
  /** Blocks: the line around them, and a second, finer line inside it. */
  block: { line: number; inner?: boolean };
  /** Rows sit straight on the page, or on a sheet of their own. */
  list: 'page' | 'sheet';
  /** Groups in the list: rows between rules, or a block each. */
  groups: 'row' | 'block';
  /** The picked one is filled, or underlined. `filled`: the others have a soft fill too. */
  chip: { line: number; mark: 'fill' | 'under'; filled?: boolean };
  /** Inputs: one line below, or a box. */
  field: { kind: 'under' | 'box'; line: number; fill?: 'bg' | 'card' };
  /** `soft`: second buttons are filled, not outlined. */
  button: { face: string; size: number; line: number; soft?: boolean };
  /** In-screen tabs: index tabs, a board's strip, underlined words, or a track with a sliding piece. */
  tabs: 'index' | 'strip' | 'under' | 'track';
  /** A page's title band: space around the title, and the line below it. */
  band: { x: number; top: number; bottom: number; line: 'none' | 'board' | 'hair' | 'double' };
  /** The initial of a person: a disc, a tile or a ring. */
  initial: 'disc' | 'tile' | 'ring';
  /** Outline of a picked day in the calendar. */
  pick: number;
  /** Size of the amount being typed. */
  amount: number;
  boldIcons: boolean;
  /** Title of the pages with a plain bar on top. */
  nav: { fontFamily: string; fontSize: number };
  /** Status bar icons, by dark mode. */
  statusBar: { light: 'light' | 'dark'; dark: 'light' | 'dark' };
}

export interface Theme extends Palette {
  look: Look;
  dark: boolean;
  form: Form;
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

const LOOKS: Record<Look, Pick<Theme, 'type' | 'face' | 'display' | 'radius' | 'rule' | 'form'>> = {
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
    form: {
      people: false,
      block: { line: 1 },
      list: 'page',
      groups: 'row',
      chip: { line: 1, mark: 'fill' },
      field: { kind: 'under', line: 1.5 },
      button: { face: 'RozhaOne-Regular', size: 18, line: 1.5 },
      tabs: 'index',
      band: { x: 30, top: 20, bottom: 20, line: 'none' },
      initial: 'disc',
      pick: 1.5,
      amount: 58,
      boldIcons: false,
      nav: { fontFamily: 'RozhaOne-Regular', fontSize: 21 },
      statusBar: { light: 'light', dark: 'light' },
    },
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
    form: {
      people: false,
      block: { line: 2 },
      list: 'page',
      groups: 'row',
      chip: { line: 2, mark: 'fill' },
      field: { kind: 'box', line: 2 },
      button: { face: 'AnekLatinCondensed-Bold', size: 21, line: 2 },
      tabs: 'strip',
      band: { x: space.lg, top: space.sm, bottom: space.md, line: 'board' },
      initial: 'tile',
      pick: 2,
      amount: 76,
      boldIcons: true,
      nav: { fontFamily: 'AnekLatinCondensed-ExtraBold', fontSize: 24 },
      statusBar: { light: 'dark', dark: 'dark' },
    },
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
    form: {
      people: true,
      block: { line: 0 },
      list: 'page',
      groups: 'block',
      chip: { line: 1, mark: 'fill', filled: true },
      field: { kind: 'box', line: 1, fill: 'bg' },
      button: { face: 'FamiljenGrotesk-SemiBold', size: 17, line: 1.5 },
      tabs: 'under',
      band: { x: space.lg, top: space.sm, bottom: 0, line: 'none' },
      initial: 'disc',
      pick: 1.5,
      amount: 58,
      boldIcons: false,
      nav: { fontFamily: 'FamiljenGrotesk-Bold', fontSize: 19 },
      statusBar: { light: 'dark', dark: 'light' },
    },
  },
  silent: {
    face: { regular: 'Nunito-Regular', semibold: 'Nunito-SemiBold', bold: 'Nunito-SemiBold' },
    display: 'Nunito-Light',
    type: {
      hero: { fontFamily: 'Nunito-Light', fontSize: 50, lineHeight: 60, letterSpacing: -0.5 },
      h1: { fontFamily: 'Nunito-Light', fontSize: 30, lineHeight: 39 },
      h2: { fontFamily: 'Nunito-Regular', fontSize: 20, lineHeight: 28 },
      h3: { fontFamily: 'Nunito-SemiBold', fontSize: 16, lineHeight: 23 },
      body: { fontFamily: 'Nunito-Regular', fontSize: 16, lineHeight: 23 },
      small: { fontFamily: 'Nunito-Regular', fontSize: 14, lineHeight: 20 },
      caption: { fontFamily: 'Nunito-SemiBold', fontSize: 13, lineHeight: 18 },
    },
    radius: { sm: 12, md: 20, lg: 26, pill: 999 },
    rule: 0,
    form: {
      people: false,
      block: { line: 0 },
      list: 'sheet',
      groups: 'block',
      chip: { line: 0, mark: 'fill', filled: true },
      field: { kind: 'box', line: 1, fill: 'card' },
      button: { face: 'Nunito-SemiBold', size: 16.5, line: 0, soft: true },
      tabs: 'track',
      band: { x: space.lg + 2, top: space.md, bottom: space.sm, line: 'none' },
      initial: 'disc',
      pick: 1.5,
      amount: 58,
      boldIcons: false,
      nav: { fontFamily: 'Nunito-Regular', fontSize: 19 },
      statusBar: { light: 'dark', dark: 'light' },
    },
  },
  minimal: {
    face: { regular: 'WorkSans-Regular', semibold: 'WorkSans-Medium', bold: 'WorkSans-Medium' },
    display: 'WorkSans-Light',
    type: {
      hero: { fontFamily: 'WorkSans-Light', fontSize: 76, lineHeight: 86, letterSpacing: -3.4 },
      h1: { fontFamily: 'WorkSans-Light', fontSize: 35, lineHeight: 42, letterSpacing: -1 },
      h2: { fontFamily: 'WorkSans-Regular', fontSize: 19, lineHeight: 26, letterSpacing: -0.3 },
      h3: { fontFamily: 'WorkSans-Medium', fontSize: 15.5, lineHeight: 22 },
      body: { fontFamily: 'WorkSans-Regular', fontSize: 15.5, lineHeight: 22 },
      small: { fontFamily: 'WorkSans-Regular', fontSize: 13.5, lineHeight: 19 },
      caption: { fontFamily: 'WorkSans-Medium', fontSize: 12.5, lineHeight: 17 },
    },
    radius: { sm: 0, md: 0, lg: 0, pill: 0 },
    rule: 1,
    form: {
      people: false,
      block: { line: 1 },
      list: 'page',
      groups: 'row',
      chip: { line: 0, mark: 'under' },
      field: { kind: 'under', line: 1 },
      button: { face: 'WorkSans-Medium', size: 15.5, line: 1 },
      tabs: 'under',
      band: { x: space.lg, top: space.lg, bottom: space.sm, line: 'none' },
      initial: 'ring',
      pick: 1,
      amount: 62,
      boldIcons: false,
      nav: { fontFamily: 'WorkSans-Medium', fontSize: 16.5 },
      statusBar: { light: 'dark', dark: 'light' },
    },
  },
  office: {
    face: { regular: 'IBMPlexSans-Regular', semibold: 'IBMPlexSans-Medium', bold: 'IBMPlexSans-SemiBold' },
    display: 'IBMPlexSans-SemiBold',
    type: {
      hero: { fontFamily: 'IBMPlexSans-SemiBold', fontSize: 40, lineHeight: 50, letterSpacing: -0.8 },
      h1: { fontFamily: 'IBMPlexSans-SemiBold', fontSize: 24, lineHeight: 31, letterSpacing: -0.3 },
      h2: { fontFamily: 'IBMPlexSans-SemiBold', fontSize: 17.5, lineHeight: 24 },
      h3: { fontFamily: 'IBMPlexSans-Medium', fontSize: 15.5, lineHeight: 21 },
      body: { fontFamily: 'IBMPlexSans-Regular', fontSize: 15.5, lineHeight: 22 },
      small: { fontFamily: 'IBMPlexSans-Regular', fontSize: 13.5, lineHeight: 19 },
      caption: { fontFamily: 'IBMPlexSans-Medium', fontSize: 12.5, lineHeight: 17 },
    },
    radius: { sm: 5, md: 7, lg: 9, pill: 7 },
    rule: 1,
    form: {
      people: false,
      block: { line: 1 },
      list: 'sheet',
      groups: 'block',
      chip: { line: 1, mark: 'fill', filled: true },
      field: { kind: 'box', line: 1, fill: 'card' },
      button: { face: 'IBMPlexSans-SemiBold', size: 16, line: 1 },
      tabs: 'track',
      band: { x: space.lg, top: space.sm, bottom: space.md, line: 'none' },
      initial: 'tile',
      pick: 1.5,
      amount: 52,
      boldIcons: false,
      nav: { fontFamily: 'IBMPlexSans-SemiBold', fontSize: 18 },
      statusBar: { light: 'light', dark: 'light' },
    },
  },
  classic: {
    face: { regular: 'EBGaramond-Regular', semibold: 'EBGaramond-SemiBold', bold: 'EBGaramond-SemiBold' },
    display: 'EBGaramond-Medium',
    // Garamond is small for its size: every step is a little larger than in the other looks.
    type: {
      hero: { fontFamily: 'EBGaramond-Medium', fontSize: 62, lineHeight: 70, letterSpacing: -0.8 },
      h1: { fontFamily: 'EBGaramond-Medium', fontSize: 33, lineHeight: 41 },
      h2: { fontFamily: 'EBGaramond-SemiBold', fontSize: 22.5, lineHeight: 29 },
      h3: { fontFamily: 'EBGaramond-SemiBold', fontSize: 18, lineHeight: 24 },
      body: { fontFamily: 'EBGaramond-Regular', fontSize: 18, lineHeight: 24 },
      small: { fontFamily: 'EBGaramond-Regular', fontSize: 15.5, lineHeight: 21 },
      caption: { fontFamily: 'EBGaramond-SemiBold', fontSize: 14, lineHeight: 19 },
    },
    radius: { sm: 2, md: 2, lg: 2, pill: 2 },
    rule: 1,
    form: {
      people: false,
      block: { line: 1, inner: true },
      list: 'page',
      groups: 'row',
      chip: { line: 1, mark: 'fill' },
      field: { kind: 'under', line: 1 },
      button: { face: 'EBGaramond-SemiBold', size: 19, line: 1 },
      tabs: 'under',
      band: { x: space.lg, top: space.md, bottom: space.md, line: 'double' },
      initial: 'ring',
      pick: 1.5,
      amount: 64,
      boldIcons: false,
      nav: { fontFamily: 'EBGaramond-SemiBold', fontSize: 21 },
      statusBar: { light: 'dark', dark: 'light' },
    },
  },
};

const cache = new Map<string, Theme>();
export function themeFor(look: Look, dark: boolean): Theme {
  const key = `${look}:${dark}`;
  let t = cache.get(key);
  if (!t) {
    t = { look, dark, ...palettes[look][dark ? 'dark' : 'light'], ...LOOKS[look], chart: CHART_COLORS[look][dark ? 'dark' : 'light'], statusBar: LOOKS[look].form.statusBar[dark ? 'dark' : 'light'] };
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
