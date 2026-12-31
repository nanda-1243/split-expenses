/**
 * A drawing as plain data: SVG elements with their attributes. The app turns it into
 * react-native-svg (PictureSvg.tsx), the tests into an .svg file, so both show the same picture.
 */
export type Tag = 'g' | 'defs' | 'linearGradient' | 'stop' | 'path' | 'rect' | 'circle' | 'ellipse' | 'image' | 'text';

export interface PicNode {
  tag: Tag;
  attrs: Record<string, string | number>;
  /** Child elements, or the words of a text. */
  children?: PicNode[] | string;
}

export const el = (tag: Tag, attrs: PicNode['attrs'], children?: PicNode['children']): PicNode => ({ tag, attrs, children });

export const path = (d: string, fill: string, more: PicNode['attrs'] = {}) => el('path', { d, fill, ...more });
export const stroke = (d: string, color: string, width: number, more: PicNode['attrs'] = {}) =>
  el('path', { d, fill: 'none', stroke: color, strokeWidth: width, strokeLinecap: 'round', strokeLinejoin: 'round', ...more });
export const circle = (cx: number, cy: number, r: number, fill: string, more: PicNode['attrs'] = {}) => el('circle', { cx, cy, r, fill, ...more });
export const rect = (x: number, y: number, width: number, height: number, fill: string, more: PicNode['attrs'] = {}) =>
  el('rect', { x, y, width, height, fill, ...more });
export const at = (x: number, y: number, children: PicNode[], scale = 1) =>
  el('g', { transform: `translate(${x} ${y})${scale === 1 ? '' : ` scale(${scale})`}` }, children);

/** Top-to-bottom gradient; use it as fill="url(#id)". A stop is its place, its colour and, unless it's solid, its opacity. */
export const fade = (id: string, stops: [number, string, number?][]): PicNode =>
  el('linearGradient', { id, x1: '0', y1: '0', x2: '0', y2: '1' }, stops.map(([offset, stopColor, stopOpacity = 1]) => el('stop', { offset: String(offset), stopColor, ...(stopOpacity < 1 ? { stopOpacity } : {}) })));
