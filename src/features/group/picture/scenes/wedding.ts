/** A mandap with marigolds and banana trees, a dhol, and sweets. */
import { at, circle, el, path, rect, stroke, type PicNode } from '../node';
import { bulbs, garland, marigolds, person, shadow, turn } from './props';
import { WHITE_CARD, type Scene } from './scene';

const banana = (x: number, y: number, s: number, flip: number): PicNode =>
  at(x, y, [
    path('M-2.6 0 L-1.8 -40 H1.8 L2.6 0Z', '#8DBB5A'),
    path(turn('M0 -38 L-5 -66 C1 -62 5 -52 0 -38Z', 0, flip), '#6FB95B'),
    at(0, -38, [-78, -40, 8, 42].map((a, i) => path(turn('M0 0 C6 -9 24 -11 36 -2 C24 7 8 7 0 0Z', a * flip, flip), i % 2 ? '#3F8A3C' : '#57A64B'))),
  ], s);
const pillar = (x: number, top: number, foot: number, w: number): PicNode[] => [rect(x - w / 2, top, w, foot - top, '#E9B44C'), rect(x + w * 0.1, top, w * 0.4, foot - top, '#C98E2E'), ...Array.from({ length: 7 }, (_, i) => rect(x - w / 2, top + 5 + i * 8, w, 2.6, i % 2 ? '#F07C1A' : '#C8321E'))];
const dome = (x: number, y: number, r: number): PicNode[] => [path(`M${x - r} ${y} C${x - r * 1.1} ${y - r * 0.8} ${x - r * 0.3} ${y - r} ${x} ${y - r * 1.5} C${x + r * 0.3} ${y - r} ${x + r * 1.1} ${y - r * 0.8} ${x + r} ${y}Z`, '#F2B733'), path(`M${x + r * 0.25} ${y} C${x + r * 0.6} ${y - r * 0.6} ${x + r * 0.2} ${y - r} ${x} ${y - r * 1.5} C${x + r * 0.3} ${y - r} ${x + r * 1.1} ${y - r * 0.8} ${x + r} ${y}Z`, '#D1901F'), circle(x, y - r * 1.55, 1.8, '#FFF3D0')];
const strand = (x: number, y: number, n: number, r = 2) => marigolds(Array.from({ length: n }, (_, i) => [x, y + i * r * 1.8]), r);

export const wedding: Scene = {
  id: 'wedding',
  name: 'Wedding mandap',
  sky: [[0, '#0B3836'], [0.55, '#186154'], [1, '#6BB08C']],
  land: [[0, '#14594D'], [1, '#07302C']],
  top: [
    path('M0 200 V150 C10 132 36 130 46 146 C58 134 80 138 84 154 C96 146 112 150 116 162 H244 C248 148 266 144 276 152 C284 134 308 132 318 146 C330 134 354 138 360 148 V200Z', '#124B42'),
    ...bulbs(180, 112, -6, 104, 14, 13, '#0A2B28', ['#FFE3A3', '#FFD07A'], 2), ...bulbs(180, 112, 366, 104, 14, 13, '#0A2B28', ['#FFE3A3', '#FFD07A'], 2),
    circle(180, 158, 66, '#FFE3A3', { fillOpacity: 0.12 }),
    // back drape
    rect(128, 134, 104, 58, '#A81F3C'), ...[138, 152, 166, 180, 194, 208, 222].map((x, i) => rect(x - 3.5, 134, 7, 58, i % 2 ? '#8E1732' : '#BF2A49')), circle(180, 158, 18, '#F2B733'), circle(180, 158, 15, '#FFE9A8'),
    // the couple
    at(168, 188, [path('M-9 0 L-6 -16 H6 L9 0Z', '#F6E7C8'), path('M-6.6 -28 C-6 -31 6 -31 6.6 -28 L6 -13 H-6Z', '#FFF3DC'), stroke('M-3 -30 L4 -14', '#C8321E', 2.4), circle(0, -34.6, 4.8, '#9A6240'), path('M-5.6 -35 C-7 -44 7 -44 5.6 -35 C2 -38 -2 -38 -5.6 -35Z', '#C8321E'), path('M3 -41 L7 -48 L6.6 -40Z', '#F2B733'), ...strand(-3.6, -28, 4, 1.4), ...strand(3.6, -28, 4, 1.4)]),
    at(192, 188, [path('M-11 0 L-6 -17 H6 L11 0Z', '#D9264A'), path('M-10.6 -3.4 H10.6 L11.4 0 H-11.4Z', '#F2B733'), path('M-7.6 -36 C-8 -45 8 -45 7.6 -36 L9 -12 H-9Z', '#E4486A'), path('M-5 -28 H5 L5 -14 H-5Z', '#D9264A'), circle(0, -33.6, 4.6, '#A26A45'), path('M-4.8 -33.6 C-5 -40 5 -40 4.8 -33.6 C2 -37 -2 -37 -4.8 -33.6Z', '#1E1420'), circle(0, -36.6, 1.1, '#F2B733'), ...strand(-3.4, -27, 4, 1.4), ...strand(3.4, -27, 4, 1.4)]),
    // canopy
    ...pillar(134, 130, 190, 5), ...pillar(226, 130, 190, 5), ...pillar(112, 130, 196, 7), ...pillar(248, 130, 196, 7),
    ...dome(112, 124, 10), ...dome(248, 124, 10), ...dome(180, 124, 17), rect(100, 123, 160, 7, '#E9B44C', { rx: 1.4 }), rect(100, 127.6, 160, 2.4, '#C98E2E'),
    ...[112, 146, 180, 214].map((x) => path(`M${x} 130 H${x + 34} C${x + 30} 143 ${x + 4} 143 ${x} 130Z`, '#FFF3DC')), ...[112, 146, 180, 214].map((x) => path(`M${x} 130 H${x + 34} C${x + 28} 137 ${x + 6} 137 ${x} 130Z`, '#D9264A')),
    ...[112, 146, 180, 214].flatMap((x) => garland(x, 131, x + 34, 131, 7, 11, 1.9)), ...[146, 214].flatMap((x) => strand(x, 134, 6)), ...[118, 242].flatMap((x) => strand(x, 134, 9)),
    banana(100, 196, 0.96, -1), banana(260, 196, 0.96, 1),
    rect(94, 190, 172, 7, '#C8412B'), rect(88, 195, 184, 6, '#A8321F'),
    // fire, and people who clap
    at(180, 192, [path('M-8 0 L-6 -5 H6 L8 0Z', '#7A3421'), path('M0 -17 C5 -11 5 -5 0 -5 C-5 -5 -5 -11 0 -17Z', '#FF9A2E'), path('M0 -12 C2 -9 2 -6 0 -6 C-2 -6 -2 -9 0 -12Z', '#FFF0B0')]),
    person(30, 197, 1, { top: '#F2C230', legs: '#F6F4EA', arms: 'M4 -16 L8 -20 M-4 -16 L7 -19' }), person(48, 197, 0.94, { top: '#8E3B6E', long: true, legs: '#6B2653', robe: true, arms: 'M4 -16 L8 -20' }), person(66, 198, 0.7, { top: '#7FC6E8', legs: '#2F3E73', arms: 'M4 -16 L8 -21' }),
    person(330, 197, 1, { top: '#E4603F', legs: '#F6F4EA', arms: 'M-4 -16 L-8 -20 M4 -16 L-7 -19' }), person(312, 197, 0.94, { top: '#3FA08A', long: true, legs: '#24705F', robe: true, arms: 'M-4 -16 L-8 -20' }), person(348, 197, 0.96, { top: '#F6E7C8', legs: '#7A5034', arms: 'M-4 -16 L-8 -19' }),
    rect(0, 197, 360, 20, '#14594D'),
  ],
  foot: [
    ...garland(-6, 26, 122, 38, 9, 25, 3.4), ...garland(122, 38, 238, 38, 6, 22, 3.4), ...garland(238, 38, 366, 26, 9, 25, 3.4), ...[122, 238].flatMap((x) => [...strand(x, 40, 5, 3), circle(x, 68, 4.4, '#E0457B')]),
    // dhol
    at(66, 92, [
      shadow(0, 2, 42, 4), path('M-30 -31 C-14 -40 14 -40 30 -31 V-3 C14 5 -14 5 -30 -3Z', '#C8412B'), path('M-30 -10 C-14 -2 14 -2 30 -10 V-3 C14 5 -14 5 -30 -3Z', '#9E2A1B'),
      stroke('M-28 -30 L-18 0 L-9 -35 L0 2 L9 -35 L18 0 L28 -30', '#FFF3DC', 1.7), el('ellipse', { cx: -30, cy: -17, rx: 6, ry: 15.6, fill: '#F2B733' }), el('ellipse', { cx: -31, cy: -17, rx: 4.4, ry: 12.8, fill: '#FFF3DC' }), el('ellipse', { cx: 30, cy: -17, rx: 6, ry: 15.6, fill: '#D1901F' }),
      stroke('M-46 -34 L-30 -20', '#8A5A33', 2.6), stroke('M33 -24 L49 -34 C53 -36 55 -32 52 -30', '#8A5A33', 2.6),
    ]),
    // sweets
    at(180, 92, [
      shadow(0, 3, 38, 3.4), el('ellipse', { cx: 0, cy: -1, rx: 40, ry: 6.4, fill: '#D1901F' }), el('ellipse', { cx: 0, cy: -2.6, rx: 38, ry: 5.4, fill: '#F7D070' }),
      ...[[-22, -8], [-9, -8], [4, -8], [17, -8], [-15.6, -17], [-2.6, -17], [10.4, -17], [-9, -26], [4, -26]].flatMap(([x, y]) => [circle(x, y, 7, '#F29A1F'), circle(x - 2, y - 2.4, 1.3, '#FFD07A'), circle(x + 2.4, y + 1, 1, '#C9700D')]),
      path('M24 -4 l7 -9 l7 9 l-7 4Z', '#F6F4EA'), path('M31 -13 l7 9 l-7 4Z', '#C3CAD6'),
    ]),
    // presents and a kalash
    at(286, 94, [
      shadow(2, 1, 34, 3.6), rect(-26, -27, 34, 27, '#8E3B6E', { rx: 1.6 }), rect(-13, -27, 7, 27, '#F2B733'), rect(-28, -32, 38, 7, '#A34A84', { rx: 1.4 }), rect(-13, -32, 7, 7, '#FFD07A'), path('M-9.6 -32 C-20 -34 -22 -44 -14 -43 C-10 -42 -9.6 -36 -9.6 -32Z M-9.6 -32 C1 -34 3 -44 -5 -43 C-9 -42 -9.6 -36 -9.6 -32Z', '#F2B733'),
      rect(10, -19, 26, 19, '#2F8FA8', { rx: 1.6 }), rect(20, -19, 5, 19, '#FFF3DC'), rect(10, -11.6, 26, 4, '#FFF3DC'),
    ]),
    at(340, 94, [shadow(0, 1, 15), path('M-7 -30 C-18 -26 -17 -3 -7 0 H7 C17 -3 18 -26 7 -30Z', '#D98A2B'), path('M3 -30 C12 -26 11 -3 3 0 H7 C17 -3 18 -26 7 -30Z', '#B66C18'), rect(-9, -33, 18, 4, '#F2B04A', { rx: 1.6 }), path('M-9 -33 C-18 -37 -20 -44 -18 -49 C-11 -47 -7 -41 -5 -33Z M9 -33 C18 -37 20 -44 18 -49 C11 -47 7 -41 5 -33Z', '#4F9A4B'), path('M-8 -34 C-9 -48 -2 -52 0 -56 C2 -52 9 -48 8 -34Z', '#8A5A33'), stroke('M-11 -15 L11 -15', '#C8321E', 2)]),
    ...[[18, 98], [116, 98], [130, 90], [236, 99], [248, 92], [104, 101]].map(([x, y], i) => el('ellipse', { cx: x, cy: y, rx: 3.2, ry: 1.8, fill: ['#E0457B', '#F7B733', '#F07C1A'][i % 3] })),
  ],
  look: { ...WHITE_CARD, card: '#FFFDF8' },
};
