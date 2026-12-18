// Pure data (no react-native import) so tests can check it: see test/theme-contrast.test.ts.
/**
 * Colour tokens. Every text/background pair used by the UI meets WCAG AA (4.5:1 for text,
 * 3:1 for input borders and large text) in BOTH schemes: see test/theme-contrast.test.ts.
 */
export const palette = {
  light: {
    bg: '#F6F7F9',
    card: '#FFFFFF',
    text: '#0F172A',
    textMuted: '#556274',
    border: '#E2E8F0', // decorative card/row separators
    inputBorder: '#7A8AA0', // form-field outlines: ≥ 3:1 against card and bg
    primary: '#0F766E', // teal: brand
    primaryText: '#FFFFFF',
    owed: '#15803D', // green = owed to you
    owe: '#C2410C', // orange-red = you owe
    settled: '#556274',
    danger: '#B91C1C',
    dangerText: '#FFFFFF',
    chip: '#EEF2F6',
    chipActive: '#CCFBF1',
    overlay: 'rgba(15, 23, 42, 0.45)',
  },
  dark: {
    bg: '#0B1120',
    card: '#111827',
    text: '#F1F5F9',
    textMuted: '#A8B5C7',
    border: '#273244',
    inputBorder: '#6B7B92',
    primary: '#2DD4BF',
    primaryText: '#042F2E',
    owed: '#4ADE80',
    owe: '#FB923C',
    settled: '#A8B5C7',
    danger: '#F87171',
    dangerText: '#450A0A',
    chip: '#1F2937',
    chipActive: '#134E4A',
    overlay: 'rgba(0, 0, 0, 0.6)',
  },
};
