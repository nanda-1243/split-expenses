/** Lamps on the river steps at dusk, temple spires behind. */
import { at, circle, el, path, rect, stroke, type PicNode } from '../node';
import { bird } from './parts';
import { person, turn } from './props';
import { WHITE_CARD, type Scene } from './scene';

const spire = (x: number, y: number, w: number, h: number, fill: string, shade: string): PicNode =>
  at(x, y, [
    path(`M${-w / 2} 0 C${-w / 2} ${-h * 0.55} ${-w * 0.24} ${-h * 0.86} ${-w * 0.13} ${-h} H${w * 0.13} C${w * 0.24} ${-h * 0.86} ${w / 2} ${-h * 0.55} ${w / 2} 0Z`, fill),
    path(`M${w * 0.1} 0 C${w * 0.1} ${-h * 0.55} ${w * 0.05} ${-h * 0.86} 0 ${-h} H${w * 0.13} C${w * 0.24} ${-h * 0.86} ${w / 2} ${-h * 0.55} ${w / 2} 0Z`, shade),
    el('ellipse', { cx: 0, cy: -h, rx: w * 0.22, ry: 1.9, fill: '#F2B04A' }), stroke(`M0 ${-h} V${-h - 9}`, '#F2B04A', 1.3), circle(0, -h - 4, 1.8, '#F2B04A'),
    path(`M0 ${-h - 9} L9 ${-h - 7} L0 ${-h - 4.6}Z`, '#FF8A3C'),
  ]);
const parasol = (x: number, y: number, tilt: number, s = 1): PicNode =>
  at(x, y, [stroke(turn('M0 0 L0 -18', tilt), '#5A2F1E', 1.3), path(turn('M-14 -16 C-10 -25 10 -25 14 -16 C6 -18 -6 -18 -14 -16Z', tilt), '#F2B04A'), path(turn('M0 -17.4 C5 -17.6 10 -17 14 -16 C10 -22 5 -23 0 -23Z', tilt), '#D98A2B')], s);
/** A leaf cup with a flame and flowers, floating. */
const floating = (x: number, y: number, s: number): PicNode =>
  at(x, y, [
    circle(0, -9, 22, '#FFB547', { fillOpacity: 0.1 }), circle(0, -9, 13, '#FFB547', { fillOpacity: 0.18 }), el('ellipse', { cx: 0, cy: 5, rx: 15, ry: 2.2, fill: '#FFC861', fillOpacity: 0.45 }), el('ellipse', { cx: 1, cy: 10, rx: 9, ry: 1.5, fill: '#FFC861', fillOpacity: 0.3 }),
    path('M-14 -5 L14 -5 C12 2 6 4 0 4 C-6 4 -12 2 -14 -5Z', '#3F8A4B'), path('M2 -5 L14 -5 C12 2 6 4 0 4Z', '#2F6E3A'),
    ...[-9, -4.5, 5, 9.5].map((dx, i) => circle(dx, -5.6, 2.8, i % 2 ? '#F7B733' : '#F0662A')),
    path('M0 -21 C5 -14.6 4.4 -7 0 -7 C-4.4 -7 -5 -14.6 0 -21Z', '#FF9A2E'), path('M0 -16 C2.2 -12.6 2 -8.4 0 -8.4 C-2 -8.4 -2.2 -12.6 0 -16Z', '#FFF0B0'),
  ], s);
/** A priest lifting a tiered lamp. */
const aarti = (x: number, y: number): PicNode[] => [
  circle(x + 8, y - 27, 11, '#FFC861', { fillOpacity: 0.3 }),
  person(x, y, 0.8, { top: '#F28A2E', legs: '#FFF3E0', robe: true, arms: 'M4 -16.6 L9 -23 M-4 -16.6 L-7 -11' }),
  stroke(`M${x + 7.6} ${y - 18} V${y - 23}`, '#F2B04A', 1.4), path(`M${x + 2.4} ${y - 24.4} h10.4 l-2 2.4 h-6.4Z`, '#F2B04A'),
  ...[3.6, 7.6, 11.6].map((d) => path(`M${x + d} ${y - 29.6} q2 3 0 5 q-2 -2 0 -5Z`, '#FFF0B0')),
];

export const ghats: Scene = {
  id: 'ghats',
  name: 'River steps at dusk',
  sky: [[0, '#251A54'], [0.45, '#6A3480'], [0.68, '#D9687A'], [0.82, '#F9BE80'], [1, '#F9BE80']],
  land: [[0, '#31266F'], [1, '#140F42']],
  top: [
    circle(120, 136, 30, '#FFE9B8', { fillOpacity: 0.2 }), circle(120, 136, 15, '#FFE9B8'),
    bird(156, 112, 0.7, '#4B2560'), bird(168, 106, 0.55, '#4B2560'), bird(146, 105, 0.5, '#4B2560'),
    spire(28, 160, 26, 38, '#A9588C', '#97497F'), spire(152, 160, 20, 26, '#A9588C', '#97497F'), spire(206, 160, 24, 36, '#A9588C', '#97497F'), spire(330, 160, 22, 30, '#A9588C', '#97497F'),
    path('M0 170 V150 H14 V146 H48 V152 H86 V156 H136 V150 H166 V154 H192 V148 H222 V156 H310 V150 H360 V170Z', '#A9588C'),
    // front row
    spire(62, 160, 32, 50, '#5B2C6B', '#47205A'), spire(38, 160, 17, 26, '#5B2C6B', '#47205A'), spire(272, 158, 40, 58, '#5B2C6B', '#47205A'), spire(244, 160, 19, 32, '#5B2C6B', '#47205A'), spire(300, 160, 19, 32, '#5B2C6B', '#47205A'),
    path('M0 176 V158 H22 V154 H84 V160 H112 V164 H176 V158 H226 V154 H320 V160 H338 V152 H360 V176Z', '#5B2C6B'),
    ...[[6, 163], [30, 160], [44, 160], [58, 160], [72, 160], [96, 165], [184, 163], [198, 163], [212, 163], [236, 160], [252, 160], [268, 160], [284, 160], [300, 160], [344, 158]].map(([x, y]) => path(`M${x} ${y + 9} v-5 q3.4 -5 6.8 0 v5Z`, '#FFC861')),
    // steps
    ...['#C27A78', '#AE6871', '#985769', '#80475F', '#683753', '#4F2A49'].map((c, i) => rect(0, 170 + i * 5, 360, 5.4, c)),
    parasol(26, 181, -14), parasol(88, 184, 10, 0.9), parasol(340, 182, 12), parasol(232, 180, -10, 0.8),
    person(44, 186, 0.66, { top: '#2F8FA8', arms: 'M4 -16 L8 -13' }), person(54, 186, 0.66, { top: '#E4502F', long: true, legs: '#B9331A', robe: true }), person(106, 189, 0.66, { top: '#F6F4EA' }), person(248, 186, 0.66, { top: '#F2C230', long: true, legs: '#D99A1E', robe: true }), person(258, 186, 0.6, { top: '#3F8A4B' }), person(318, 188, 0.66, { top: '#D9508A', long: true, legs: '#A83468', robe: true }),
    ...[136, 168, 200].flatMap((x) => [rect(x - 10, 190, 20, 5, '#FFD9A0', { rx: 1 }), ...aarti(x, 190)]),
    rect(0, 199, 360, 18, '#31266F'), ...[136, 168, 200].map((x) => rect(x + 5, 199, 5, 14, '#FFC861', { rx: 2, fillOpacity: 0.4 })),
  ],
  foot: [
    stroke('M20 16 q8 -4 16 0 t16 0 M290 12 q8 -4 16 0 t16 0 M150 48 q7 -3 14 0 t14 0 M64 94 q7 -3 14 0 t14 0 M318 44 q7 -3 14 0 t14 0', '#7D72C4', 1.5, { strokeOpacity: 0.6 }),
    at(96, 70, [
      el('ellipse', { cx: 0, cy: 7, rx: 60, ry: 4, fill: '#0B0830', fillOpacity: 0.5 }),
      stroke('M27 -14 L46 12', '#D9A441', 1.9), path('M10 -3 C9 -17 13 -22 19 -22 C25 -22 28 -17 28 -3Z', '#F6F4EA'), stroke('M21 -18 L30 -12', '#8A5A3C', 2.6), circle(20, -27, 4.8, '#8A5A3C'), path('M15 -27 C14.6 -34 25.4 -34 25 -27 C22 -29.6 18 -29.6 15 -27Z', '#F28A2E'),
      path('M-36 -3 C-37 -15 -33 -19 -28 -19 C-23 -19 -20 -15 -20 -3Z', '#2F8FA8'), circle(-28, -23.6, 4.4, '#A26A45'), path('M-32.6 -23.4 C-33 -30 -23 -30 -23.4 -23.4 C-26 -26 -30 -26 -32.6 -23.4Z', '#1E1420'),
      path('M-18 -23 C-19 -30 -7 -30 -8 -23 L-7.4 -13 H-18.6Z', '#1E1420'), path('M-21 -3 C-22 -15 -18 -19 -13 -19 C-8 -19 -5 -15 -5 -3Z', '#E4502F'), circle(-13, -23.4, 4.2, '#A26A45'), path('M-17.2 -23 C-17.4 -29 -8.6 -29 -8.8 -23 C-11 -25.6 -15 -25.6 -17.2 -23Z', '#1E1420'),
      path('M-62 -12 C-48 -3 -32 -2 0 -2 C32 -2 50 -3 66 -14 C62 1 48 8 32 8 H-30 C-48 8 -58 0 -62 -12Z', '#8E3B22'), path('M-57 -6 C-42 1 38 2 61 -7 L58 -2 C40 5 -40 5 -54 -2Z', '#F2B04A'),
    ]),
    floating(204, 74, 0.86), floating(256, 92, 1.15), floating(300, 64, 0.75), floating(336, 88, 1), floating(24, 96, 1), floating(168, 98, 0.8),
  ],
  look: { ...WHITE_CARD, card: '#FFFDF8' },
};
