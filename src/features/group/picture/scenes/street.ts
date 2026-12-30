/** The street at dusk: lit windows, washing on the roof, an auto and a scooter. */
import { circle, path, rect, stroke } from '../node';
import { autoRickshaw, road, scooter } from './parts';
import { FOOT, WHITE_CARD, type Scene } from './scene';

const lit = new Set([1, 3, 4, 8, 10, 14, 17, 19]);
const block = (x: number, y: number, w: number, fill: string, windows: string) => [
  rect(x, y, w, 240 - y, fill),
  ...Array.from({ length: Math.floor((w - 8) / 11) * 4 }, (_, i) => {
    const across = Math.floor((w - 8) / 11);
    return rect(x + 6 + (i % across) * 11, y + 9 + Math.floor(i / across) * 13, 5, 7, windows, { fillOpacity: (i * 7) % 5 < 2 ? 0.75 : 0.16 });
  }),
];

export const street: Scene = {
  id: 'street',
  name: 'Home street',
  sky: [[0, '#221C52'], [0.5, '#5B3A78'], [0.8, '#D0657A'], [1, '#F6AE7C']],
  land: [[0, '#1D1840'], [1, '#120E2B']],
  top: [
    circle(196, 119, 19, '#FBE3B5', { fillOpacity: 0.14 }),
    circle(196, 119, 11, '#FBE3B5'),
    ...[[20, 112, 0.8], [66, 120, 0.6], [118, 108, 0.9], [160, 104, 0.7], [338, 60, 0.8], [300, 96, 0.7], [346, 84, 0.6], [292, 18, 0.7]].map(([x, y, r]) => circle(x, y, r, '#FFFFFF', { fillOpacity: 0.8 })),
    path('M0 166 H26 V148 H54 V160 H78 V138 H104 V170 H140 V146 H168 V158 H196 V142 H222 V240 H0Z', '#7A4478'),
    ...block(6, 164, 46, '#4A2F66', '#FFC861'),
    ...block(58, 150, 38, '#3F2A60', '#FFC861'),
    ...block(112, 160, 52, '#4A2F66', '#FFC861'),
    ...block(172, 152, 36, '#3F2A60', '#FFC861'),
    // the building: water tank, lit windows, washing on the line
    rect(318, 92, 20, 15, '#120E2B', { rx: 3 }),
    stroke('M321 107 V112 M335 107 V112', '#120E2B', 2),
    rect(224, 112, 124, 128, '#241D50'),
    rect(224, 112, 30, 128, '#322A66'),
    rect(217, 107, 138, 7, '#120E2B', { rx: 2 }),
    ...Array.from({ length: 20 }, (_, i) => rect(232 + (i % 5) * 23, 122 + Math.floor(i / 5) * 21, 15, 12, lit.has(i) ? '#FFC861' : '#40387A', { rx: 1.2 })),
    stroke('M238 107 V95 M284 107 V95 M238 96 Q261 101 284 96', '#120E2B', 1.2),
    path('M243 97 h8 v9 h-8Z', '#E4502F'),
    path('M255 98.5 h9 v7 h-9Z', '#8FD0E8'),
    path('M268 98 h7 v8 h-7Z', '#F6D36B'),
    path('M0 200 H360 V240 H0Z', '#1D1840'),
  ],
  foot: [
    path(`M0 30 h40 v12 h34 v-20 h28 v24 h52 v-14 h36 v10 h46 v-20 h30 v16 h44 v-12 h50 V${FOOT} H0Z`, '#1A1540'),
    ...[30, 302].flatMap((x) => [
      path(`M${x + 9} 24 L${x + 26} 64 H${x - 8}Z`, '#FFD98A', { fillOpacity: 0.13 }),
      stroke(`M${x} 64 V24 Q${x} 19 ${x + 6} 19`, '#3D3570', 2),
      path(`M${x + 4} 18 h10 l-2 5 h-6Z`, '#FFD98A'),
    ]),
    ...road('#120E2B'),
    autoRickshaw(112, FOOT - 20, 1),
    scooter(238, FOOT - 20, 0.95),
  ],
  look: WHITE_CARD,
};
