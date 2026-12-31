// Pure data (no react-native import) so tests can check it: see test/theme-contrast.test.ts.
/**
 * Colour tokens of the looks, light and dark. Every text/background pair used by the UI meets
 * WCAG AA (4.5:1 for text, 3:1 for input borders and large text) in all of them: see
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

const silentLight: Palette = {
  bg: '#E6EBE9', // fog
  card: '#F5F8F6', // pebbles, lighter than the page
  panel: '#F5F8F6',
  panelBorder: '#F5F8F6',
  text: '#33413F',
  textMuted: '#566461',
  border: '#D6DEDB',
  inputBorder: '#74837E',
  primary: '#3F5B59',
  primaryText: '#F5F8F6',
  title: '#33413F',
  owed: '#33624A',
  owe: '#8A4637',
  settled: '#566461',
  danger: '#8A4637',
  dangerText: '#FFFFFF',
  chip: '#DAE2DF',
  chipActive: '#C9D6D2',
  selBg: '#3F5B59',
  selText: '#F5F8F6',
  selBorder: '#3F5B59',
  header: '#E6EBE9',
  headerText: '#33413F',
  headerMuted: '#566461',
  tabBar: '#E6EBE9',
  tabText: '#566461',
  tabActive: '#2C4543',
  overlay: 'rgba(40, 54, 52, 0.45)',
};
const silentDark: Palette = {
  bg: '#171D1E',
  card: '#212A2B',
  panel: '#212A2B',
  panelBorder: '#212A2B',
  text: '#CBD5D2',
  textMuted: '#98A6A2',
  border: '#2E3939',
  inputBorder: '#6E7D79',
  primary: '#A9C4BC',
  primaryText: '#17211F',
  title: '#CBD5D2',
  owed: '#9CC7AE',
  owe: '#E0A998',
  settled: '#98A6A2',
  danger: '#E0A998',
  dangerText: '#2B100A',
  chip: '#2A3435',
  chipActive: '#3A4748',
  selBg: '#A9C4BC',
  selText: '#17211F',
  selBorder: '#A9C4BC',
  header: '#171D1E',
  headerText: '#CBD5D2',
  headerMuted: '#98A6A2',
  tabBar: '#171D1E',
  tabText: '#98A6A2',
  tabActive: '#CFE3DD',
  overlay: 'rgba(0, 0, 0, 0.6)',
};

const minimalLight: Palette = {
  bg: '#FFFFFF',
  card: '#FFFFFF',
  panel: '#FFFFFF',
  panelBorder: '#DADADA',
  text: '#0A0A0A',
  textMuted: '#666666',
  border: '#E3E3E3',
  inputBorder: '#8A8A8A',
  primary: '#0A0A0A',
  primaryText: '#FFFFFF',
  title: '#0A0A0A',
  owed: '#0A0A0A',
  owe: '#D0310F', // the one colour on the screen
  settled: '#666666',
  danger: '#D0310F',
  dangerText: '#FFFFFF',
  chip: '#F3F3F3',
  chipActive: '#E8E8E8',
  selBg: '#0A0A0A',
  selText: '#FFFFFF',
  selBorder: '#0A0A0A',
  header: '#FFFFFF',
  headerText: '#0A0A0A',
  headerMuted: '#666666',
  tabBar: '#FFFFFF',
  tabText: '#666666',
  tabActive: '#0A0A0A',
  overlay: 'rgba(0, 0, 0, 0.45)',
};
const minimalDark: Palette = {
  bg: '#000000',
  card: '#000000',
  panel: '#000000',
  panelBorder: '#333333',
  text: '#F5F5F5',
  textMuted: '#A0A0A0',
  border: '#292929',
  inputBorder: '#7A7A7A',
  primary: '#F5F5F5',
  primaryText: '#000000',
  title: '#F5F5F5',
  owed: '#F5F5F5',
  owe: '#FF7A5C',
  settled: '#A0A0A0',
  danger: '#FF7A5C',
  dangerText: '#2A0800',
  chip: '#1A1A1A',
  chipActive: '#2B2B2B',
  selBg: '#F5F5F5',
  selText: '#000000',
  selBorder: '#F5F5F5',
  header: '#000000',
  headerText: '#F5F5F5',
  headerMuted: '#A0A0A0',
  tabBar: '#000000',
  tabText: '#A0A0A0',
  tabActive: '#F5F5F5',
  overlay: 'rgba(0, 0, 0, 0.7)',
};

const officeLight: Palette = {
  bg: '#EFF3F8',
  card: '#FFFFFF', // sheets of paper on a desk
  panel: '#FFFFFF',
  panelBorder: '#D3DBE6',
  text: '#16233B',
  textMuted: '#55637C',
  border: '#E1E7EF',
  inputBorder: '#7886A0',
  primary: '#1B4FBF',
  primaryText: '#FFFFFF',
  title: '#16233B',
  owed: '#0B7048',
  owe: '#B42318',
  settled: '#55637C',
  danger: '#B42318',
  dangerText: '#FFFFFF',
  chip: '#E6ECF5',
  chipActive: '#D6E2F8',
  selBg: '#E0EAFC',
  selText: '#173F9B',
  selBorder: '#1B4FBF',
  header: '#12264A', // navy
  headerText: '#FFFFFF',
  headerMuted: '#C3CEE3',
  tabBar: '#FFFFFF',
  tabText: '#55637C',
  tabActive: '#1B4FBF',
  overlay: 'rgba(12, 24, 48, 0.5)',
};
const officeDark: Palette = {
  bg: '#0C1424',
  card: '#152036',
  panel: '#152036',
  panelBorder: '#2A3856',
  text: '#E6ECF7',
  textMuted: '#A3B1CB',
  border: '#243150',
  inputBorder: '#6F7FA0',
  primary: '#8FB4FF',
  primaryText: '#0A1A3A',
  title: '#E6ECF7',
  owed: '#6FD3A2',
  owe: '#FF9C92',
  settled: '#A3B1CB',
  danger: '#FF9C92',
  dangerText: '#33060A',
  chip: '#1D2A45',
  chipActive: '#2A3C63',
  selBg: '#213A6B',
  selText: '#CFE0FF',
  selBorder: '#8FB4FF',
  header: '#101C34',
  headerText: '#FFFFFF',
  headerMuted: '#A9B7D3',
  tabBar: '#101A2E',
  tabText: '#A3B1CB',
  tabActive: '#8FB4FF',
  overlay: 'rgba(0, 0, 0, 0.65)',
};

const classicLight: Palette = {
  bg: '#FBF8EE', // laid paper
  card: '#FBF8EE',
  panel: '#F5EFDD',
  panelBorder: '#C2A25A', // gold
  text: '#1F2A24',
  textMuted: '#5B6158',
  border: '#DDD5BF',
  inputBorder: '#878268',
  primary: '#1D4A38', // bottle green
  primaryText: '#FBF8EE',
  title: '#1D4A38',
  owed: '#1D5A3E',
  owe: '#8E2A22', // oxblood
  settled: '#5B6158',
  danger: '#8E2A22',
  dangerText: '#FFFFFF',
  chip: '#F1EAD5',
  chipActive: '#E6DCBC',
  selBg: '#1D4A38',
  selText: '#FBF8EE',
  selBorder: '#1D4A38',
  header: '#FBF8EE',
  headerText: '#1D4A38',
  headerMuted: '#5B6158',
  tabBar: '#F5EFDD',
  tabText: '#5B6158',
  tabActive: '#1D4A38',
  overlay: 'rgba(20, 34, 27, 0.5)',
};
const classicDark: Palette = {
  bg: '#0F1E18',
  card: '#0F1E18',
  panel: '#172B22',
  panelBorder: '#8C7540',
  text: '#EFE8D4',
  textMuted: '#B4B9A5',
  border: '#2C4035',
  inputBorder: '#7F8C7C',
  primary: '#DDBE7A',
  primaryText: '#1B2A1F',
  title: '#DDBE7A',
  owed: '#A5D3B0',
  owe: '#F0A394',
  settled: '#B4B9A5',
  danger: '#F0A394',
  dangerText: '#35100A',
  chip: '#1B3027',
  chipActive: '#3A4426',
  selBg: '#DDBE7A',
  selText: '#1B2A1F',
  selBorder: '#DDBE7A',
  header: '#0F1E18',
  headerText: '#EFE8D4',
  headerMuted: '#B4B9A5',
  tabBar: '#13251D',
  tabText: '#B4B9A5',
  tabActive: '#DDBE7A',
  overlay: 'rgba(0, 0, 0, 0.65)',
};

export const palettes: Record<Look, { light: Palette; dark: Palette }> = {
  bahi: { light: bahiLight, dark: bahiDark },
  station: { light: stationLight, dark: stationDark },
  faces: { light: facesLight, dark: facesDark },
  silent: { light: silentLight, dark: silentDark },
  minimal: { light: minimalLight, dark: minimalDark },
  office: { light: officeLight, dark: officeDark },
  classic: { light: classicLight, dark: classicDark },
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
  silent: {
    light: ['#3F5B59', '#B08B6F', '#8C9F78', '#7C8FA6', '#A97F8A', '#C2B78A', '#BFC9C6'],
    dark: ['#A9C4BC', '#D0AE94', '#A9BC93', '#93A8C2', '#C49CA7', '#8F875F', '#4B5857'],
  },
  minimal: {
    light: ['#0A0A0A', '#8A8A8A', '#4A4A4A', '#B4B4B4', '#6E6E6E', '#C9C9C9', '#E0E0E0'],
    dark: ['#F5F5F5', '#7E7E7E', '#BDBDBD', '#565656', '#9C9C9C', '#444444', '#2E2E2E'],
  },
  office: {
    light: ['#1B4FBF', '#12A08A', '#E09B2D', '#7A4FC9', '#C94A6A', '#5E9BE6', '#B8C2D3'],
    dark: ['#8FB4FF', '#4CCBB3', '#F0B755', '#B395F2', '#F0879F', '#4A78C9', '#46557A'],
  },
  classic: {
    light: ['#1D4A38', '#B8964A', '#8E2A22', '#5D7F8A', '#7A5B3A', '#93A581', '#CFC6AE'],
    dark: ['#DDBE7A', '#7FB593', '#D98072', '#8FB2BD', '#B48E66', '#5F7D5A', '#475B4D'],
  },
};
