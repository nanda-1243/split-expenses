/** Text sizes for the shared picture: SVG text neither wraps nor says how wide it is. */
import { TEXT_WIDTHS } from './widths.generated';

export type PicFont = keyof typeof TEXT_WIDTHS;

const cache = new Map<PicFont, Map<string, number>>();
function widthsOf(font: PicFont): Map<string, number> {
  let m = cache.get(font);
  if (!m) {
    m = new Map(Object.entries(TEXT_WIDTHS[font]).flatMap(([w, chars]) => [...(chars as string)].map((c): [string, number] => [c, Number(w) / 1000])));
    cache.set(font, m);
  }
  return m;
}

/** Width of a line. Letters the font doesn't have (other scripts, emoji) come from the phone's own font: counted wide, so they never run over. */
export function textWidth(text: string, font: PicFont, size: number): number {
  const w = widthsOf(font);
  let sum = 0;
  for (const c of text) sum += w.get(c) ?? (/\p{M}|\u200d|\ufe0f/u.test(c) ? 0.35 : 1.1);
  return sum * size;
}

/** The start of the text that fits, never cutting through a letter and its marks. */
function fitting(text: string, max: number, measure: (s: string) => number): string {
  const units = text.match(/\P{M}(?:\p{M}|\u200d\P{M}|\ufe0f)*/gu) ?? [];
  let out = '';
  for (const u of units) {
    if (out && measure(out + u) > max) break;
    out += u;
  }
  return out;
}

/** Breaks a text into lines of at most `max`; words that are too long are cut, and text past the last line ends in "…". */
export function wrap(text: string, font: PicFont, size: number, max: number, maxLines = Infinity): string[] {
  const measure = (s: string) => textWidth(s, font, size);
  const lines: string[] = [];
  let line = '';
  for (let word of text.trim().split(/[ \n\t]+/)) {
    if (line && measure(`${line} ${word}`) <= max) {
      line = `${line} ${word}`;
      continue;
    }
    if (line) lines.push(line);
    while (measure(word) > max) {
      const head = fitting(word, max, measure);
      if (head.length >= word.length) break;
      lines.push(head);
      word = word.slice(head.length);
    }
    line = word;
  }
  lines.push(line);
  if (lines.length <= maxLines) return lines;
  const last = lines.slice(maxLines - 1).join(' ');
  return [...lines.slice(0, maxLines - 1), `${fitting(last, max - measure('…'), measure).trimEnd()}…`];
}
