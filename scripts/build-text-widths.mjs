// Letter widths of the fonts used in the shared cost picture, so its layout can be worked out before
// anything is drawn. Reads assets/fonts, writes src/features/group/picture/widths.generated.ts.
// Run it again when one of these fonts changes:  node scripts/build-text-widths.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FONTS = ['FamiljenGrotesk-Regular', 'FamiljenGrotesk-SemiBold', 'FamiljenGrotesk-Bold', 'AnekLatin-Medium', 'AnekLatin-Bold', 'AnekLatinCondensed-ExtraBold'];

/** Unicode code point -> width in thousandths of the font size (cmap format 4 + hmtx). */
function widths(file) {
  const b = readFileSync(file);
  const table = {};
  for (let i = 0; i < b.readUInt16BE(4); i++) table[b.toString('latin1', 12 + i * 16, 16 + i * 16)] = b.readUInt32BE(20 + i * 16);
  const unitsPerEm = b.readUInt16BE(table.head + 18);
  const metrics = b.readUInt16BE(table.hhea + 34);
  const width = (glyph) => Math.round((b.readUInt16BE(table.hmtx + Math.min(glyph, metrics - 1) * 4) * 1000) / unitsPerEm);
  const out = new Map();
  for (let i = 0; i < b.readUInt16BE(table.cmap + 2); i++) {
    const s = table.cmap + b.readUInt32BE(table.cmap + 8 + i * 8);
    if (b.readUInt16BE(s) !== 4) continue;
    const n = b.readUInt16BE(s + 6) / 2;
    for (let k = 0; k < n; k++) {
      const end = b.readUInt16BE(s + 14 + k * 2);
      const start = b.readUInt16BE(s + 16 + n * 2 + k * 2);
      const delta = b.readUInt16BE(s + 16 + n * 4 + k * 2);
      const at = s + 16 + n * 6 + k * 2;
      const offset = b.readUInt16BE(at);
      for (let c = start; c <= end && c < 0xffff; c++) {
        const raw = offset ? b.readUInt16BE(at + offset + (c - start) * 2) : c;
        const glyph = offset && !raw ? 0 : (raw + delta) & 0xffff;
        if (glyph) out.set(c, width(glyph));
      }
    }
  }
  return out;
}

const lines = FONTS.map((font) => {
  const all = [...widths(join(root, 'assets/fonts', `${font}.ttf`))].filter(([c]) => c >= 0x20).sort((x, y) => x[0] - y[0]);
  const byWidth = new Map();
  for (const [c, w] of all) byWidth.set(w, (byWidth.get(w) ?? '') + String.fromCharCode(c));
  return `  ${JSON.stringify(font)}: {${[...byWidth].sort((x, y) => x[0] - y[0]).map(([w, chars]) => `${w}:${JSON.stringify(chars)}`).join(',')}},`;
});
writeFileSync(
  join(root, 'src/features/group/picture/widths.generated.ts'),
  `// Made by scripts/build-text-widths.mjs. Do not edit.\n/** Font -> width in thousandths of the font size -> the characters that wide. */\nexport const TEXT_WIDTHS = {\n${lines.join('\n')}\n} as const;\n`,
);
