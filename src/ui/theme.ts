import { useColorScheme } from 'react-native';

import { palette } from './palette';

export { palette };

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
