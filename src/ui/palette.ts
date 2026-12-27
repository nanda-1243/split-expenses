// Pure data (no react-native import) so tests can check it: see test/theme-contrast.test.ts.
/**
 * Colour tokens of the three looks, light and dark. Every text/background pair used by the UI meets
 * WCAG AA (4.5:1 for text, 3:1 for input borders and large text) in all six: see
 * test/theme-contrast.test.ts.
 */
import type { Look } from './look';

export interface Palette {
  bg: string;
  /** Lists sit straight on the page; card is what's behind their rows. */
  card: string;
  /** Tinted block for a self-contained piece of content. */
  panel: string;
  panelBorder: string;
  text: string;
  textMuted: string;
  /** Row separators and rules (decorative). */
  border: string;
  /** Form-field outlines: at least 3:1 against bg. */
  inputBorder: string;
  /** Links, main buttons. */
  primary: string;
  primaryText: string;
  /** Section titles. */
  title: string;
  owed: string;
  owe: string;
  settled: string;
  danger: string;
  dangerText: string;
  /** Neutral fill. */
  chip: string;
  /** Soft highlight that still carries `text`. */
  chipActive: string;
  /** The selected chip. */
  selBg: string;
  selText: string;
  selBorder: string;
  /** Page headers and the tab bar. */
  header: string;
  headerText: string;
  headerMuted: string;
  tabBar: string;
  tabText: string;
  tabActive: string;
  overlay: string;
}

const bahiLight: Palette = {
  bg: '#FFFDF6', // ledger paper
  card: '#FFFDF6',
  panel: '#FFF3CF', // turmeric label
  panelBorder: '#D9B45B',
  text: '#182A5C', // fountain-pen blue
  textMuted: '#525F85',
  border: '#C9D8EB', // ruled lines
  inputBorder: '#7685AB',
  primary: '#B3141D', // cloth red
  primaryText: '#FFFFFF',
  title: '#B3141D',
  owed: '#1D479E',
  owe: '#B3141D',
  settled: '#525F85',
  danger: '#B3141D',
  dangerText: '#FFFFFF',
  chip: '#F6EFDA',
  chipActive: '#FFE9A8',
  selBg: '#FFE9A8',
  selText: '#7D0B12',
  selBorder: '#B3141D',
  header: '#B3141D',
  headerText: '#FFFFFF',
  headerMuted: '#FFE3DD',
  tabBar: '#B3141D',
  tabText: '#FFD9D2',
  tabActive: '#FFFFFF',
  overlay: 'rgba(60, 8, 12, 0.5)',
};
const bahiDark: Palette = {
  bg: '#1B1315',
  card: '#1B1315',
  panel: '#2C2018',
  panelBorder: '#7A5F2C',
  text: '#EFE8D8',
  textMuted: '#BDB0A2',
  border: '#40313A',
  inputBorder: '#8D7B7E',
  primary: '#FF9A93',
  primaryText: '#3D0509',
  title: '#FF9A93',
  owed: '#A9C2FF',
  owe: '#FF9A93',
  settled: '#BDB0A2',
  danger: '#FF9A93',
  dangerText: '#3D0509',
  chip: '#2E2225',
  chipActive: '#54401A',
  selBg: '#54401A',
  selText: '#FFE9A8',
  selBorder: '#E2B84F',
  header: '#7A0E15',
  headerText: '#FFFFFF',
  headerMuted: '#FFDAD4',
  tabBar: '#7A0E15',
  tabText: '#F6C6BF',
  tabActive: '#FFFFFF',
  overlay: 'rgba(0, 0, 0, 0.65)',
};

const stationLight: Palette = {
  bg: '#FFFFFF',
  card: '#FFFFFF',
  panel: '#F4F2EA',
  panelBorder: '#131313',
  text: '#131313',
  textMuted: '#4C4C48',
  border: '#131313',
  inputBorder: '#131313',
  primary: '#131313',
  primaryText: '#FFD21C',
  title: '#131313',
  owed: '#0A733A',
  owe: '#C81D1A',
  settled: '#4C4C48',
  danger: '#C81D1A',
  dangerText: '#FFFFFF',
  chip: '#F1EFE6',
  chipActive: '#FFE273',
  selBg: '#131313',
  selText: '#FFD21C',
  selBorder: '#131313',
  header: '#FFD21C', // station signboard
  headerText: '#131313',
  headerMuted: '#3A3300',
  tabBar: '#FFFFFF',
  tabText: '#131313',
  tabActive: '#131313',
  overlay: 'rgba(0, 0, 0, 0.55)',
};
const stationDark: Palette = {
  bg: '#121212',
  card: '#121212',
  panel: '#212019',
  panelBorder: '#77735F',
  text: '#F6F4EA',
  textMuted: '#BFBBAB',
  border: '#4C4A3F',
  inputBorder: '#918D7B',
  primary: '#FFD21C',
  primaryText: '#131313',
  title: '#F6F4EA',
  owed: '#7FE3A4',
  owe: '#FF938B',
  settled: '#BFBBAB',
  danger: '#FF938B',
  dangerText: '#2A0503',
  chip: '#26251E',
  chipActive: '#5A4900',
  selBg: '#FFD21C',
  selText: '#131313',
  selBorder: '#FFD21C',
  header: '#FFD21C',
  headerText: '#131313',
  headerMuted: '#3A3300',
  tabBar: '#1B1A15',
  tabText: '#F6F4EA',
  tabActive: '#131313',
  overlay: 'rgba(0, 0, 0, 0.7)',
};

const facesLight: Palette = {
  bg: '#FFFFFF',
  card: '#FFFFFF',
  panel: '#F5F4F8',
  panelBorder: '#F5F4F8',
  text: '#1C1A22',
  textMuted: '#625F6A',
  border: '#E6E4EA',
  inputBorder: '#85818F',
  primary: '#1C1A22',
  primaryText: '#FFFFFF',
  title: '#1C1A22',
  owed: '#1B7543',
  owe: '#C2351A',
  settled: '#625F6A',
  danger: '#C2351A',
  dangerText: '#FFFFFF',
  chip: '#F2F1F5',
  chipActive: '#E3E0EA',
  selBg: '#1C1A22',
  selText: '#FFFFFF',
  selBorder: '#1C1A22',
  header: '#FFFFFF',
  headerText: '#1C1A22',
  headerMuted: '#625F6A',
  tabBar: '#FFFFFF',
  tabText: '#625F6A',
  tabActive: '#1C1A22',
  overlay: 'rgba(28, 26, 34, 0.5)',
};
const facesDark: Palette = {
  bg: '#131217',
  card: '#131217',
  panel: '#211F27',
  panelBorder: '#211F27',
  text: '#F3F1F7',
  textMuted: '#B5B1C0',
  border: '#34313D',
  inputBorder: '#807B8D',
  primary: '#F3F1F7',
  primaryText: '#1C1A22',
  title: '#F3F1F7',
  owed: '#6FD79C',
  owe: '#FF9A80',
  settled: '#B5B1C0',
  danger: '#FF9A80',
  dangerText: '#3A0D02',
  chip: '#25232C',
  chipActive: '#3D3948',
  selBg: '#F3F1F7',
  selText: '#1C1A22',
  selBorder: '#F3F1F7',
  header: '#131217',
  headerText: '#F3F1F7',
  headerMuted: '#B5B1C0',
  tabBar: '#1A181F',
  tabText: '#B5B1C0',
  tabActive: '#F3F1F7',
  overlay: 'rgba(0, 0, 0, 0.65)',
};

export const palettes: Record<Look, { light: Palette; dark: Palette }> = {
  bahi: { light: bahiLight, dark: bahiDark },
  station: { light: stationLight, dark: stationDark },
  faces: { light: facesLight, dark: facesDark },
};

/**
 * People colours (Faces look), in the order people are met; the first is always "you".
 * All carry white initials at 4.5:1 or better.
 */
export const PEOPLE_COLORS = ['#CF3A20', '#2F55D4', '#9A6100', '#8B3B8F', '#17789B', '#3F7A33', '#B83A78', '#5B5F6B', '#0F766E', '#7A4B2A'] as const;

/** Chart slices, biggest first. The last is for "Other". Labels sit beside the slices, never on them. */
export const CHART_COLORS: Record<Look, { light: readonly string[]; dark: readonly string[] }> = {
  bahi: {
    light: ['#182A5C', '#B3141D', '#E0A526', '#5F84C2', '#7D3B1E', '#D98C8C', '#A7B2CC'],
    dark: ['#A9C2FF', '#FF9A93', '#E9BE55', '#6C8FD6', '#C98A62', '#B4555A', '#6F6570'],
  },
  station: {
    light: ['#131313', '#F2B900', '#0A733A', '#C81D1A', '#2B62B8', '#8B8672', '#CFCBBB'],
    dark: ['#FFD21C', '#F6F4EA', '#5FCB8A', '#FF938B', '#7DAAF0', '#9C967E', '#5B584A'],
  },
  faces: {
    light: ['#2F55D4', '#F3A712', '#CF3A20', '#3F7A33', '#8B3B8F', '#17789B', '#B9B6C2'],
    dark: ['#7F9BF5', '#F6BC4B', '#F0785F', '#7FBF70', '#C97FCD', '#5FB6D6', '#6A6675'],
  },
};
