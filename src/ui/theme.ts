import { useColorScheme } from 'react-native';

const palette = {
  light: {
    bg: '#F6F7F9',
    card: '#FFFFFF',
    text: '#0F172A',
    textMuted: '#64748B',
    border: '#E2E8F0',
    primary: '#0F766E', // teal: brand
    primaryText: '#FFFFFF',
    owed: '#15803D', // green = owed to you
    owe: '#C2410C', // orange-red = you owe
    settled: '#94A3B8',
    danger: '#B91C1C',
    chip: '#EEF2F6',
    chipActive: '#CCFBF1',
  },
  dark: {
    bg: '#0B1120',
    card: '#111827',
    text: '#F1F5F9',
    textMuted: '#94A3B8',
    border: '#1F2937',
    primary: '#2DD4BF',
    primaryText: '#042F2E',
    owed: '#4ADE80',
    owe: '#FB923C',
    settled: '#64748B',
    danger: '#F87171',
    chip: '#1F2937',
    chipActive: '#134E4A',
  },
};

export type Theme = typeof palette.light;

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? palette.dark : palette.light;
}

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
export const radius = { sm: 8, md: 12, lg: 16, pill: 999 };
export const font = {
  h1: { fontSize: 28, fontWeight: '700' as const },
  h2: { fontSize: 20, fontWeight: '700' as const },
  h3: { fontSize: 16, fontWeight: '600' as const },
  body: { fontSize: 15 },
  small: { fontSize: 13 },
  caption: { fontSize: 11, fontWeight: '600' as const, letterSpacing: 0.6 },
  money: { fontVariant: ['tabular-nums' as const] },
};
