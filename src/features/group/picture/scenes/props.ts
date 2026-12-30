/** People, palms, lamps and lights for the scenes. x, y is where they stand or hang, s their size (1 = as drawn). */
import { at, circle, el, path, rect, stroke, type PicNode } from '../node';

const round = (v: number) => Math.round(v * 10) / 10;

/** The same path turned by `deg` around 0,0, and mirrored first when `flip` is -1. Only for absolute M, L, C, Q and Z. */
export const turn = (d: string, deg: number, flip = 1): string => {
  const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  return d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, a, b) => `${round(a * flip * c - b * s)} ${round(a * flip * s + b * c)}`);
};

/** Many round spots of one colour as a single shape, so a phone has less to draw. */
export const spots = (points: number[][], r: number, fill: string, more: PicNode['attrs'] = {}): PicNode =>
  path(points.map(([x, y]) => `M${round(x - r)} ${round(y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`).join(''), fill, more);

/** `n` points of a wire that hangs from x1, y1 to x2, y2, and the wire itself. */
export const hang = (x1: number, y1: number, x2: number, y2: number, sag: number, n: number) => ({
  wire: `M${x1} ${y1} Q${(x1 + x2) / 2} ${(y1 + y2) / 2 + sag * 2} ${x2} ${y2}`,
  points: Array.from({ length: n }, (_, i) => (i + 0.5) / n).map((t) => [round(x1 + (x2 - x1) * t), round(y1 + (y2 - y1) * t + sag * 4 * t * (1 - t))]),
});

export const bulbs = (x1: number, y1: number, x2: number, y2: number, sag: number, n: number, wire: string, colours: string[], r = 2.4): PicNode[] => {
  const h = hang(x1, y1, x2, y2, sag, n);
  const of = (c: number) => h.points.filter((_, i) => i % colours.length === c).map(([x, y]) => [x, y + r]);
  return [stroke(h.wire, wire, 1), ...colours.flatMap((colour, c) => [spots(of(c), r * 2.6, colour, { fillOpacity: 0.16 }), spots(of(c), r, colour)])];
};

const FROND = 'M0 0 C9 -10 25 -10 33 7 C23 1 12 0 0 0Z';
/** Coconut palm, 66 high; `lean` -1 leans left. */
export const coconutPalm = (x: number, y: number, s: number, lean = 1, leaf = '#1F7A4D', shade = '#155A38', trunk = '#6E4329'): PicNode =>
  at(x, y, [
    path(turn('M-3 0 C-2 -20 1 -38 8 -55 L12 -54 C7 -36 4 -18 4 0Z', 0, lean), trunk),
    at(10 * lean, -55, [
      ...[-8, -62, 34].map((a) => path(turn(FROND, a * -1, -1), shade)),
      ...[-58, -14, 32].map((a) => path(turn(FROND, a), leaf)),
      circle(-2, 3, 2.4, trunk), circle(3, 3.4, 2.4, trunk),
    ]),
  ], s);

export interface Look { top: string; legs?: string; skin?: string; hair?: string; long?: boolean; arms?: string; robe?: boolean }
/** Someone standing, 27 high. `arms` is a line from the shoulder (about ±4, -17). */
export const person = (x: number, y: number, s: number, { top, legs = '#2B2D42', skin = '#9A6240', hair = '#1E1420', long, arms, robe }: Look): PicNode =>
  at(x, y, [
    robe ? path('M-3.8 -10 H3.8 L5.4 0 H-5.4Z', legs) : path('M-3.6 -10 H3.6 L3.3 0 H0.7 L0 -7 L-0.7 0 H-3.3Z', legs),
    ...(long ? [path('M-4.3 -23 C-5 -29 5 -29 4.3 -23 L4.6 -14.5 H-4.6Z', hair)] : []),
    path('M-2.6 -19 H2.6 C4.6 -19 5.2 -17.6 5.2 -16 L4.6 -7.5 H-4.6 L-5.2 -16 C-5.2 -17.6 -4.6 -19 -2.6 -19Z', top),
    circle(0, -22.6, 3.7, skin),
    path('M-4 -22.4 C-4.6 -28.4 4.6 -28.4 4 -22.4 C2.4 -24.8 -2.4 -24.8 -4 -22.4Z', hair),
    ...(arms ? [stroke(arms, skin, 2.1)] : []),
  ], s);

/** Clay lamp, 19 wide. */
export const diya = (x: number, y: number, s: number, clay = '#C4562E', rim = '#E98A4E'): PicNode =>
  at(x, y, [
    circle(0, -12, 15, '#FFC861', { fillOpacity: 0.12 }), circle(0, -12, 9, '#FFC861', { fillOpacity: 0.2 }),
    path('M-9 -6 H9 C8 -1 4 0 0 0 C-4 0 -8 -1 -9 -6Z', clay), rect(-9.5, -7.4, 19, 2.2, rim, { rx: 1 }),
    path('M0 -20 C4.8 -14 4 -8 0 -8 C-4 -8 -4.8 -14 0 -20Z', '#FF9A2E'), path('M0 -15 C2 -12 1.8 -9 0 -9 C-1.8 -9 -2 -12 0 -15Z', '#FFF0B0'),
  ], s);

/** Marigolds in two colours, one after the other; big ones get a darker eye. */
export const marigolds = (points: number[][], r: number): PicNode[] =>
  [['#F07C1A', '#C95A0C'], ['#F7B733', '#E08D12']].flatMap(([petals, eye], c) => {
    const own = points.filter((_, i) => i % 2 === c);
    return own.length ? [spots(own, r, petals), ...(r > 2.5 ? [spots(own, round(r * 0.45), eye)] : [])] : [];
  });
export const garland = (x1: number, y1: number, x2: number, y2: number, sag: number, n: number, r: number) => marigolds(hang(x1, y1, x2, y2, sag, n).points, r);

export const steam = (x: number, y: number, op = 0.4): PicNode => stroke(`M${x} ${y} q-4 -5 0 -9 t0 -8`, '#FFFFFF', 1.4, { strokeOpacity: op });

export const shadow = (cx: number, cy: number, rx: number, ry = 2.4, op = 0.22): PicNode => el('ellipse', { cx, cy, rx, ry, fill: '#000000', fillOpacity: op });
