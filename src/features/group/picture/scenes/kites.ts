/** Kites over the terraces on a January morning; a pot boiling over beside the muggu. */
import { at, circle, el, path, rect, stroke, type PicNode } from '../node';
import { cloud } from './parts';
import { person, shadow, turn } from './props';
import { FOOT, WHITE_CARD, type Scene } from './scene';

const kite = (x: number, y: number, s: number, deg: number, a: string, b: string): PicNode =>
  at(x, y, [path(turn('M0 -14 L12 0 L0 14 L-12 0Z', deg), a), path(turn('M0 -14 L12 0 L0 0Z M0 0 L0 14 L-12 0Z', deg), b), path(turn('M0 12 L5 20 L-5 20Z', deg), b), stroke(turn('M0 -14 L0 14 M-12 0 Q0 -8 12 0', deg), '#5A3421', 0.8)], s);
const string = (x1: number, y1: number, x2: number, y2: number) => stroke(`M${x1} ${y1} Q${(x1 + x2) / 2 - 6} ${(y1 + y2) / 2 + 14} ${x2} ${y2}`, '#5B7488', 0.7);
const house = (x: number, y: number, w: number, wall: string, side: string, doors: [number, number, string][]): PicNode[] => [
  rect(x, y, w, 216 - y, wall), rect(x - 2, y - 7, w + 4, 8, side), ...Array.from({ length: Math.floor(w / 9) }, (_, i) => rect(x + 3 + i * 9, y - 5, 4, 4, wall)),
  ...doors.flatMap(([dx, dy, c]) => [rect(x + dx - 1.4, y + dy - 1.4, 13.8, 17.8, '#FFF6E4'), rect(x + dx, y + dy, 5.2, 15, c), rect(x + dx + 5.8, y + dy, 5.2, 15, c)]),
];
/** Petals of the muggu, seen from the side so the circle lies on the ground. */
const FLAT = 0.42;
const ring = (n: number, r1: number, r2: number, half: number, turnBy = 0) =>
  Array.from({ length: n }, (_, i) => {
    const p = (r: number, a: number) => `${(r * Math.cos(a)).toFixed(1)} ${(r * Math.sin(a) * FLAT).toFixed(1)}`;
    const a = ((i + turnBy) / n) * 2 * Math.PI;
    return `M${p(r1, a)} Q${p((r1 + r2) / 2, a - half)} ${p(r2, a)} Q${p((r1 + r2) / 2, a + half)} ${p(r1, a)}Z`;
  }).join(' ');
const dots = (n: number, r: number, size: number, c: string) => Array.from({ length: n }, (_, i) => el('ellipse', { cx: +(r * Math.cos((i / n) * 2 * Math.PI)).toFixed(1), cy: +(r * Math.sin((i / n) * 2 * Math.PI) * FLAT).toFixed(1), rx: size, ry: size * 0.6, fill: c }));

export const kites: Scene = {
  id: 'kites',
  name: 'Kites and muggu',
  sky: [[0, '#9FD4F0'], [0.6, '#D2ECF1'], [1, '#FFEFC4']],
  land: [[0, '#B04A2C'], [1, '#7A2F1D']],
  top: [
    circle(44, 122, 24, '#FFFFFF', { fillOpacity: 0.35 }), circle(44, 122, 14, '#FFE27A'), cloud(118, 104, 0.8, '#FFFFFF', 0.85), cloud(196, 122, 0.6, '#FFFFFF', 0.8), cloud(286, 82, 0.8, '#FFFFFF', 0.85),
    ...([[98, 157, 88, 112], [66, 157, 26, 104], [168, 149, 162, 106], [246, 157, 238, 108], [258, 157, 312, 112], [330, 147, 346, 96]] as const).map(([a, b, c, d]) => string(a, b, c, d)),
    kite(88, 114, 0.95, 18, '#E4502F', '#F6C230'), kite(24, 104, 0.62, -20, '#2F9A57', '#F6F4EA'), kite(160, 108, 0.72, -12, '#D9508A', '#F6F4EA'), kite(238, 110, 0.98, 14, '#2F55D4', '#7FC6E8'), kite(312, 114, 1.15, -16, '#F28A2E', '#8E3B6E'), kite(347, 96, 0.5, 20, '#E4502F', '#F6F4EA'), kite(204, 102, 0.42, 10, '#8E3B6E', '#F6C230'), kite(126, 130, 0.42, -24, '#2F8FA8', '#FFE27A'),
    // terraces
    path('M0 214 V166 H40 V158 H72 V170 H112 V160 H150 V166 H196 V156 H228 V168 H280 V160 H318 V166 H360 V214Z', '#E9C49A'),
    ...house(136, 176, 66, '#5FB3A8', '#3F8F86', [[9, 9, '#A8321F'], [43, 9, '#A8321F']]), ...house(52, 184, 88, '#F2B84B', '#D9942E', [[12, 8, '#2F6E8A'], [60, 8, '#2F6E8A']]), ...house(-6, 172, 60, '#E88A6A', '#C96A4C', [[12, 10, '#3F6E4B'], [36, 10, '#3F6E4B']]),
    ...house(204, 184, 82, '#D9708A', '#B9526E', [[10, 8, '#F6F4EA'], [54, 8, '#F6F4EA']]), ...house(284, 174, 82, '#7FB2D9', '#5C90BA', [[10, 9, '#A8321F'], [44, 9, '#A8321F']]),
    at(20, 165, [rect(-9, -14, 18, 14, '#3A4152', { rx: 3 }), rect(-5, -17, 10, 3.4, '#2B2D38', { rx: 1 })]), at(182, 169, [stroke('M0 0 V-14', '#5A3421', 1.4), path('M-9 -17 C-6 -8 6 -8 9 -17Z', '#C3CAD6')]),
    person(98, 178, 0.86, { top: '#2F55D4', arms: 'M4 -16.6 L7 -22 M-4 -16.6 L0 -24' }), person(68, 178, 0.76, { top: '#D9508A', long: true, legs: '#8E3B6E', robe: true, arms: 'M-4 -16.6 L-2 -25 M4 -16.6 L2 -24' }), person(120, 178, 0.6, { top: '#E4502F', arms: 'M-4 -16.6 L-8 -23' }),
    person(168, 170, 0.82, { top: '#F6F4EA', arms: 'M4 -16.6 L1 -25 M-4 -16.6 L-7 -11' }), person(248, 178, 0.86, { top: '#3F8A4B', arms: 'M-4 -16.6 L-2 -25 M4 -16.6 L9 -22' }), person(268, 178, 0.8, { top: '#F6C230', long: true, legs: '#C8412B', robe: true, arms: 'M-4 -16.6 L-9 -23' }), person(330, 168, 0.82, { top: '#E4502F', arms: 'M4 -16.6 L2 -25 M-4 -16.6 L-6 -10' }),
  ],
  foot: [
    path(`M0 40 C80 32 280 32 360 40 V${FOOT} H0Z`, '#8E3822'),
    // muggu in rice flour
    at(180, 72, [
      el('ellipse', { cx: 0, cy: 0, rx: 72, ry: 30, fill: 'none', stroke: '#FFF8EA', strokeWidth: 1.6 }), el('ellipse', { cx: 0, cy: 0, rx: 67, ry: 27.8, fill: 'none', stroke: '#FFF8EA', strokeWidth: 0.9 }),
      path(ring(12, 30, 64, 0.34), '#F2B52A'), path(ring(12, 30, 64, 0.34), 'none', { stroke: '#FFF8EA', strokeWidth: 1.5 }), path(ring(12, 34, 54, 0.2), '#E4502F'),
      path(ring(8, 9, 34, 0.55, 0.5), '#D9508A'), path(ring(8, 9, 34, 0.55, 0.5), 'none', { stroke: '#FFF8EA', strokeWidth: 1.4 }), el('ellipse', { cx: 0, cy: 0, rx: 10, ry: 4.4, fill: '#FFF8EA' }), el('ellipse', { cx: 0, cy: 0, rx: 6, ry: 2.6, fill: '#F2B52A' }),
      ...dots(24, 78, 1.7, '#FFF8EA'),
    ]),
    // pot on the fire
    at(56, 94, [
      shadow(0, 1, 34, 3.6), path('M-13 -4 C-16 -14 -8 -16 -8 -24 C-2 -18 0 -14 3 -21 C9 -15 14 -11 12 -4Z', '#FF9A2E'), path('M-6 -4 C-8 -10 -3 -12 -2 -16 C2 -12 6 -10 5 -4Z', '#FFE27A'),
      path('M-28 0 V-13 H-13 V0Z M13 0 V-13 H28 V0Z', '#C8613A'), path('M-28 -9 H-13 V-7.6 H-28Z M13 -9 H28 V-7.6 H13Z', '#8E3B1E'), stroke('M-14 2 L15 -2 M-14 -2 L15 2', '#5A3421', 3),
      path('M-15 -46 C-30 -40 -28 -14 -12 -13 H12 C28 -14 30 -40 15 -46Z', '#D98A4E'), path('M6 -46 C22 -40 20 -14 6 -13 H12 C28 -14 30 -40 15 -46Z', '#B96C34'), rect(-18, -51, 36, 6, '#E9A468', { rx: 2.6 }),
      path('M-15 -51 C-18 -60 -8 -62 -6 -58 C-3 -64 6 -63 7 -58 C12 -61 18 -57 15 -51 V-47 C15 -40 10 -40 10 -47 H-6 C-6 -34 -13 -34 -13 -46Z', '#FFFFFF'),
      stroke('M-24 -30 Q0 -22 24 -30', '#F2B52A', 2), ...[-16, -8, 0, 8, 16].map((x) => circle(x, -26.6 + Math.abs(x) * 0.12, 1.7, '#C8321E')), path('M-17 -44 C-30 -50 -34 -58 -33 -64 C-24 -62 -18 -54 -17 -44Z M17 -44 C30 -50 34 -58 33 -64 C24 -62 18 -54 17 -44Z', '#3F9A4B'),
    ]),
    // sugarcane
    ...([[322, 100, 296, 20], [306, 100, 326, 16], [340, 100, 340, 22]] as const).flatMap(([x1, y1, x2, y2], k) => [
      ...[-1, 1].flatMap((d) => [0, 0.09].map((t) => { const [x, y] = [x2 + (x1 - x2) * t, y2 + (y1 - y2) * t]; return path(`M${x} ${y} C${x + d * 10} ${y - 12} ${x + d * 24} ${y - 8} ${x + d * 30} ${y + 8 - t * 40} C${x + d * 20} ${y - 2} ${x + d * 10} ${y - 2} ${x} ${y}Z`, (k + d) % 2 ? '#4F9A4B' : '#3A7F3C'); })),
      stroke(`M${x1} ${y1} L${x2} ${y2}`, ['#8E3B6E', '#7A2F5E', '#A34A7E'][k], 5), ...[0.2, 0.4, 0.6, 0.8].map((t) => circle(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, 2.9, '#E9C49A')),
    ]),
    stroke('M307 74 L333 74', '#F2B04A', 3),
  ],
  look: { ...WHITE_CARD, title: '#14304A' },
};
