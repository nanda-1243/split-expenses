/** How well one colour can be read on another (WCAG): 4.5 for words, 3 for large ones. */
export const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luminance = (c: number[]) => c.map((v) => v / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((a, x, i) => a + x * [0.2126, 0.7152, 0.0722][i], 0);
export const contrast = (a: string | number[], b: string | number[]) => {
  const [hi, lo] = [a, b].map((c) => luminance(typeof c === 'string' ? rgb(c) : c)).sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
