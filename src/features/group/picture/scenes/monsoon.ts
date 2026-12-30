/** Rain on the green hills, an auto on the road, and paper boats in the puddle. */
import { at, circle, el, path, rect, stroke, type PicNode } from '../node';
import { autoRickshaw, cloud } from './parts';
import { person, turn } from './props';
import { FOOT, WHITE_CARD, type Scene } from './scene';

/** Drops in rows, each a little off its place, so they never line up. */
const rain = (cols: number, rows: number, w: number, y: number, h: number, op: number) =>
  stroke(Array.from({ length: cols * rows }, (_, i) => {
    const x = Math.round(((i % cols) + ((i * 0.618) % 1)) * (w / cols));
    const top = Math.round(y + (Math.floor(i / cols) + ((i * 0.381) % 1)) * (h / rows));
    return `M${x} ${top} l-2.4 ${7 + (i % 3)}`;
  }).join(' '), '#E3F1EF', 1.1, { strokeOpacity: op });
const brolly = (a: string, b: string): PicNode[] => [stroke('M7 -14 V-34', '#2B2D38', 1.2), path('M-9 -31 C-8 -44 22 -44 23 -31 C18 -33 12 -33 7 -31 C2 -33 -4 -33 -9 -31Z', a), path('M7 -31 C4 -36 4 -39 7 -41 C10 -39 10 -36 7 -31Z M23 -31 C22 -38 15 -41 7 -41 C15 -39 17 -36 17 -32.4Z', b)];
const boat = (x: number, y: number, s: number, a: string, b: string): PicNode =>
  at(x, y, [
    el('ellipse', { cx: 0, cy: 2, rx: 25, ry: 3.4, fill: '#24535E', fillOpacity: 0.55 }),
    path('M-12 -9 L0 -27 L12 -9Z', b), path('M0 -27 L12 -9 H0Z', a), path('M-27 -13 L-14 2 H14 L27 -13 L0 -6Z', a), path('M-27 -13 L0 -6 L-14 2Z', b), path('M27 -13 L0 -6 L14 2Z', b, { fillOpacity: 0.55 }),
  ], s);
const leaf = (x: number, y: number, s: number, deg: number, a: string, b: string): PicNode =>
  at(x, y, [stroke(turn('M0 0 L0 -20', deg), '#2A6B45', 2.4), path(turn('M0 -16 C-16 -14 -20 -30 -14 -42 C-8 -52 -2 -56 0 -62 C2 -56 8 -52 14 -42 C20 -30 16 -14 0 -16Z', deg), a), path(turn('M0 -16 C16 -14 20 -30 14 -42 C8 -52 2 -56 0 -62Z', deg), b), stroke(turn('M0 -20 L0 -54 M0 -30 L-9 -38 M0 -30 L9 -38 M0 -40 L-6 -46 M0 -40 L6 -46', deg), '#8CC79A', 0.9)], s);

export const monsoon: Scene = {
  id: 'monsoon',
  name: 'Rainy hills',
  sky: [[0, '#1E3A46'], [0.5, '#3E6872'], [0.8, '#93B7B0'], [1, '#C2D6C4']],
  land: [[0, '#25604A'], [1, '#0F362E']],
  top: [
    cloud(-14, 98, 2, '#2C4F5A', 1), cloud(262, 92, 2.3, '#2C4F5A', 1), cloud(182, 100, 1.4, '#365E69', 1), cloud(52, 106, 1.5, '#4A7480', 1), cloud(300, 112, 1.5, '#4A7480', 1),
    path('M0 172 C30 140 60 134 92 146 C130 122 176 124 214 150 C250 130 300 126 360 146 V214 H0Z', '#7FAA9B'),
    path('M0 186 C24 152 60 148 96 162 C110 168 122 176 140 182 L180 214 H0Z', '#4C8A70'), path('M120 190 C170 156 220 150 262 160 C300 142 340 148 360 158 V214 H120Z', '#3C7A5F'),
    // waterfall
    path('M50 153 L58 150 H72 L80 157 L84 190 H44Z', '#356B57'), path('M58 152 C62 150 66 151 69 152 C70 166 72 176 74 188 H54 C56 176 57 166 58 153Z', '#E9F5F2'), stroke('M62 156 V186 M66 158 L68 186', '#A9CFCB', 1.1), ...[[54, 188, 6], [64, 190, 8], [75, 188, 6]].map(([x, y, r]) => circle(x, y, r, '#E9F5F2', { fillOpacity: 0.7 })),
    // tea rows
    ...[0, 1, 2, 3, 4].map((i) => stroke(`M${196 + i * 6} ${178 - i * 5} C${240 + i * 4} ${166 - i * 4} ${300 + i * 4} ${166 - i * 4} 364 ${176 - i * 5}`, i % 2 ? '#5C9C73' : '#2D6A4F', 3)),
    path('M0 190 C80 180 200 186 360 184 V214 H0Z', '#25604A'),
    rect(0, 189, 360, 26, '#43505C'), rect(0, 189, 360, 1.5, '#D5DEDA'), ...[14, 92, 176, 300].map((x, i) => el('ellipse', { cx: x + 14, cy: 194, rx: 22 - i * 2, ry: 2, fill: '#8FB3B8', fillOpacity: 0.6 })),
    ...[[30, 189], [318, 189]].map(([x, y]) => at(x, y, [rect(-3, -9, 6, 9, '#F6F4EA'), rect(-3, -7, 6, 2.4, '#1C1A22')])),
    path('M279 181 L372 168 V194 L279 187Z', '#FFF3C4', { fillOpacity: 0.28 }), autoRickshaw(252, 195, 0.95),
    at(134, 195, brolly('#E4502F', '#C23B22')), person(134, 195, 0.95, { top: '#F2C230', long: true, legs: '#2F55D4', arms: 'M4 -16 L7 -13' }), person(118, 196, 0.62, { top: '#F6F4EA', legs: '#2F55D4', arms: 'M4 -16 L11 -21' }),
    rain(14, 5, 364, 99, 86, 0.4),
  ],
  foot: [
    rain(5, 3, 118, 2, 36, 0.35), at(242, 0, [rain(5, 3, 118, 2, 36, 0.35)]),
    path(`M0 52 C50 42 120 48 180 44 S310 42 360 50 V${FOOT} H0Z`, '#1C4E3E'),
    path('M36 78 C40 60 110 56 180 57 C260 56 322 62 326 78 C328 94 250 100 180 100 C100 100 32 96 36 78Z', '#3F7C88'), path('M48 78 C52 64 116 60 180 61 C250 60 310 65 314 77 C314 88 246 94 180 94 C108 94 46 92 48 78Z', '#5A9BA5'),
    ...[[96, 70, 12], [232, 88, 14], [284, 74, 9], [160, 66, 7]].flatMap(([x, y, w]) => [el('ellipse', { cx: x, cy: y, rx: w, ry: w * 0.24, fill: 'none', stroke: '#CFE6E6', strokeWidth: 1, strokeOpacity: 0.8 }), el('ellipse', { cx: x, cy: y, rx: w * 0.5, ry: w * 0.12, fill: 'none', stroke: '#CFE6E6', strokeWidth: 1, strokeOpacity: 0.8 })]),
    boat(130, 86, 0.95, '#FFFFFF', '#D5E2E4'), boat(196, 76, 0.7, '#F6B4C4', '#E58BA2'), boat(258, 84, 0.85, '#FBE08A', '#E8BF4C'),
    leaf(18, 106, 1, -14, '#3E9460', '#2F7C4E'), leaf(42, 108, 0.7, 22, '#4BA56D', '#388A58'), leaf(-2, 100, 0.8, 26, '#358554', '#286E44'), leaf(344, 106, 1.05, 12, '#3E9460', '#2F7C4E'), leaf(318, 108, 0.66, -24, '#4BA56D', '#388A58'),
    // a frog who likes it
    at(300, 97, [path('M-10 0 C-12 -9 -5 -13 1 -12 C8 -12 12 -7 10 0Z', '#7DBB4B'), circle(-3, -13, 3.2, '#7DBB4B'), circle(5, -13, 3.2, '#7DBB4B'), circle(-3, -13.6, 1.5, '#1C1A22'), circle(5, -13.6, 1.5, '#1C1A22'), stroke('M-4 -6 Q1 -3 6 -6', '#3F7A33', 1.2), path('M-12 0 H-4 L-7 -4Z M12 0 H4 L7 -4Z', '#5E9A3A')]),
  ],
  look: WHITE_CARD,
};
