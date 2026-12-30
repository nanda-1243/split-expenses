/** A train crossing a viaduct, a station sign with the name, and a departures-board card. */
import { at, circle, el, path, rect, stroke, type PicNode } from '../node';
import { cloud } from './parts';
import { FOOT, type Heading, type Scene } from './scene';
import { wrap } from '../text';

const coach = (x: number, w: number): PicNode[] => [
  rect(x, 0, w, 21, '#24509E', { rx: 2.4 }), rect(x, 0, w, 4, '#D9E4F2', { rx: 1.6 }), rect(x, 14.6, w, 2.4, '#F2C230'),
  ...Array.from({ length: Math.floor((w - 12) / 9) }, (_, i) => rect(x + 8 + i * 9, 6.2, 6, 6, '#FCE9B4', { rx: 1 })),
  rect(x + 1.6, 5.4, 4, 14, '#183A78', { rx: 0.8 }),
  ...[x + 7, x + 13, x + w - 13, x + w - 7].map((cx) => circle(cx, 22, 2.6, '#20222B')),
];
const engine = (x: number): PicNode[] => [
  path(`M${x} 1.4 H${x + 38} Q${x + 48} 2 ${x + 52} 13 V19 Q${x + 52} 21 ${x + 50} 21 H${x}Z`, '#C8321E'), path(`M${x} 13.5 H${x + 52} V17 H${x}Z`, '#F6E7C8'),
  path(`M${x + 38} 4.6 Q${x + 44} 5 ${x + 47} 11 H${x + 36.5} V4.6Z`, '#CFE9F5'), rect(x + 5, 5, 26, 4.6, '#8E1F10', { rx: 1 }), circle(x + 50, 16, 1.7, '#FFF3C4'),
  stroke(`M${x + 14} 1 L${x + 19} -5 L${x + 24} 1 M${x + 12} -5.4 H${x + 26}`, '#2B2D38', 1.2),
  ...[8, 15, 34, 41].map((d) => circle(x + d, 22, 2.8, '#20222B')),
];
const palm = (x: number, y: number, s: number): PicNode =>
  at(x, y, [stroke('M0 0 C-2 -16 1 -28 5 -40', '#7A4B2A', 3), ...['M5 -40 C-6 -48 -16 -44 -20 -34 C-12 -39 -4 -40 5 -40Z', 'M5 -40 C14 -50 25 -47 29 -37 C20 -41 13 -41 5 -40Z', 'M5 -40 C-2 -54 -12 -56 -19 -51 C-10 -50 -2 -46 5 -40Z', 'M5 -40 C10 -55 20 -57 27 -53 C19 -51 12 -47 5 -40Z', 'M5 -40 C6 -30 2 -24 -4 -21 C0 -28 2 -34 5 -40Z'].map((d, i) => path(d, i % 2 ? '#2F7D4B' : '#23693C'))], s);

/** Height of the rails. */
const RAILS = 150;

/** The name on a station sign: yellow enamel, black condensed letters. */
function sign(name: string, total: string): Heading {
  const font = 'AnekLatinCondensed-ExtraBold';
  const fits = (s: number, lines: number) => wrap(name, font, s, 268).length <= lines;
  const size = [40, 33, 28].find((s) => fits(s, 1)) ?? [28, 24].find((s) => fits(s, 2)) ?? 24;
  const lines = wrap(name, font, size, 268, 2);
  const lineHeight = size * 1.05;
  const drop = (lines.length - 1) * lineHeight;
  const h = 85 + drop;
  return {
    drop,
    nodes: [
      rect(18, 16, 300, h, '#131313', { rx: 5 }),
      rect(20.5, 18.5, 295, h - 5, '#FFD21C', { rx: 3.5 }),
      rect(24, 22, 288, h - 12, 'none', { rx: 2, stroke: '#131313', strokeWidth: 1.6 }),
      ...lines.map((s, i) => el('text', { x: 34, y: 28 + size * 0.8 + i * lineHeight, fontFamily: font, fontSize: size, fill: '#131313' }, s)),
      el('text', { x: 34, y: h + 4, fontFamily: 'AnekLatin-Bold', fontSize: 14.5, fill: '#131313' }, `Cost per member · total ${total}`),
    ],
  };
}

export const train: Scene = {
  id: 'train',
  name: 'Train over the hills',
  sky: [[0, '#7CC6E8'], [0.6, '#CBEAF3'], [1, '#FFF1CF']],
  land: [[0, '#3E8E57'], [1, '#205A3A']],
  top: [
    circle(318, 40, 26, '#FFF3C4', { fillOpacity: 0.5 }), circle(318, 40, 16, '#FFE27A'),
    cloud(262, 66, 1, '#FFFFFF', 0.95), cloud(316, 92, 0.8, '#FFFFFF', 0.9), cloud(18, 116, 0.8, '#FFFFFF', 0.85),
    path('M0 150 C40 118 84 124 120 142 C160 104 214 108 250 138 C290 112 330 116 360 130 V214 H0Z', '#8CC7A6'),
    path('M0 168 C50 140 100 150 150 160 C210 138 260 146 300 156 C330 148 346 150 360 152 V214 H0Z', '#5DAA7C'),
    stroke('M40 40 V176 M296 40 V176', '#2B2D38', 5),
    palm(20, 186, 0.8), palm(338, 188, 0.95),
    path('M0 190 C80 176 180 184 360 178 V230 H0Z', '#3E8E57'),
    // viaduct
    path(`M0 175 H360 V214 H0Z ${Array.from({ length: 9 }, (_, i) => `M${6 + i * 40} 216 V198 Q${6 + i * 40} 183 ${21 + i * 40} 183 Q${36 + i * 40} 183 ${36 + i * 40} 198 V216Z`).join(' ')}`, '#C9B48E', { fillRule: 'evenodd' }),
    rect(0, RAILS + 24, 360, 4, '#8D7A5B'),
    at(0, RAILS, [...coach(-22, 78), ...coach(59, 78), ...coach(140, 78), ...engine(221)]),
  ],
  foot: [
    // platform
    path(`M0 36 C60 24 120 38 200 30 S320 26 360 34 V${FOOT} H0Z`, '#1C4F33'),
    rect(0, FOOT - 34, 360, 34, '#5C5A55'), rect(0, FOOT - 34, 360, 8, '#FFD21C'),
    ...Array.from({ length: 19 }, (_, i) => path(`M${i * 20 - 4} ${FOOT - 34} h9 l-5 8 h-9Z`, '#131313')),
    // chai stall and lamp
    at(286, FOOT - 34, [rect(-22, -26, 44, 26, '#A9502B'), rect(-22, -26, 44, 5, '#7F3517'), path('M-27 -44 H27 L30 -34 H-30Z', '#F6F4EA'), ...[-18, -4, 10].map((x) => path(`M${x} -44 h7 l1 10 h-8Z`, '#C8321E')), stroke('M-22 -34 V-26 M22 -34 V-26', '#5A3000', 2), path('M-13 -32 h9 l-1.4 6 h-6.2Z', '#D9E4F2'), rect(4, -31, 5, 5, '#FFE9A8', { rx: 1 }), rect(11, -31, 5, 5, '#FFE9A8', { rx: 1 })]),
    at(40, FOOT - 34, [stroke('M0 0 V-44 Q0 -50 7 -50', '#2B2D38', 2), path('M3 -50 H13 L11 -46 H5Z', '#FFE27A')]),
    at(76, FOOT - 34, [rect(-18, -11, 36, 3, '#7A4B2A', { rx: 1 }), rect(-18, -20, 36, 6, '#8B5A33', { rx: 1 }), stroke('M-13 -9 V0 M13 -9 V0', '#2B2D38', 2)]),
  ],
  look: {
    fonts: { title: 'AnekLatinCondensed-ExtraBold', bold: 'AnekLatin-Bold', semi: 'AnekLatin-Bold', body: 'AnekLatin-Medium' },
    title: '#131313',
    titleOn: '#FFD21C',
    footText: '#FFFFFF',
    card: '#131313',
    text: '#F6F4EA',
    muted: '#C9C6BA',
    rule: '#4C4A3F',
    owed: '#7FE3A4',
    owe: '#FF938B',
  },
  heading: sign,
};
