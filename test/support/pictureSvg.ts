/** The shared cost picture as an .svg file, to look at it without a phone. Fonts go by their file's name, as in the app. */
import type { CostPicture } from '../../src/features/group/picture/costPicture';
import type { PicNode } from '../../src/features/group/picture/node';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** Most attributes used here are written with dashes in SVG; this one keeps its capitals. */
const kebab = (k: string) => (k === 'preserveAspectRatio' ? k : k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`));
const xml = (n: PicNode): string =>
  `<${n.tag}${Object.entries(n.attrs).map(([k, v]) => ` ${kebab(k)}="${esc(String(v))}"`).join('')}>${typeof n.children === 'string' ? esc(n.children) : (n.children ?? []).map(xml).join('')}</${n.tag}>`;

export const pictureSvg = (p: CostPicture): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${p.pixels.width}" height="${p.pixels.height}" viewBox="0 0 ${p.width} ${p.height}">${p.nodes.map(xml).join('')}</svg>`;

export interface PlacedText {
  text: string;
  font: string;
  size: number;
  fill: string;
  /** Where the words stand: their start, middle or end, as `anchor` says. */
  x: number;
  y: number;
  anchor: string;
  /** In the table, not on the scene (which is a group of its own). */
  onCard: boolean;
}

/** Every text in the picture, at its place in it. */
export function placedTexts(nodes: PicNode[], dx = 0, dy = 0, scale = 1, onCard = true): PlacedText[] {
  return nodes.flatMap((n): PlacedText[] => {
    if (n.tag === 'text') {
      const a = n.attrs;
      return [{ text: n.children as string, font: String(a.fontFamily), size: Number(a.fontSize) * scale, fill: String(a.fill), x: dx + Number(a.x) * scale, y: dy + Number(a.y) * scale, anchor: String(a.textAnchor ?? 'start'), onCard }];
    }
    if (typeof n.children === 'string' || !n.children) return [];
    const m = /^translate\((\S+) (\S+)\)(?: scale\((\S+)\))?$/.exec(String(n.attrs.transform ?? 'translate(0 0)'))!;
    return placedTexts(n.children, dx + Number(m[1]) * scale, dy + Number(m[2]) * scale, scale * Number(m[3] ?? 1), false);
  });
}
