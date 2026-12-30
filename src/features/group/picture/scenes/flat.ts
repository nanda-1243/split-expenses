/** Flatmates at home in the evening: the sofa, a window on the town, carrom on the rug. */
import { at, circle, el, path, rect, stroke, type PicNode } from '../node';
import { chai } from './parts';
import { shadow } from './props';
import { FOOT, WHITE_CARD, type Scene } from './scene';

const lit = (x: number, y: number) => rect(x, y, 3, 4, '#FFD37A');
/** Someone on the sofa, 40 high, looking right or left. */
const sitting = (x: number, y: number, shirt: string, trousers: string, skin: string, long = false): PicNode =>
  at(x, y, [
    ...(long ? [path('M-6 -33 C-7 -42 7 -42 6 -33 L7 -18 H-7Z', '#1E1420')] : []),
    path('M-8 -8 C-9 -22 -6 -25 0 -25 C6 -25 9 -22 8 -8Z', shirt), stroke('M-4 -5 L-6 5 M4 -5 L6 5', trousers, 5.6), stroke('M-6 6 V16 M6 6 V16', trousers, 4.4), path('M-9.6 16 H-3 V19 H-9.6Z M3 16 H9.6 V19 H3Z', '#F6F4EA'),
    circle(0, -30.6, 5.4, skin), path('M-5.8 -30 C-6.4 -39 6.4 -39 5.8 -30 C3 -34 -3 -34 -5.8 -30Z', '#1E1420'),
  ]);
const coin = (x: number, y: number, c: string) => [el('ellipse', { cx: x, cy: y + 0.9, rx: 3.6, ry: 1.7, fill: '#8A5A33' }), el('ellipse', { cx: x, cy: y, rx: 3.6, ry: 1.7, fill: c })];

export const flat: Scene = {
  id: 'flat',
  name: 'Shared flat',
  sky: [[0, '#1F4557'], [0.6, '#2C6070'], [1, '#377482']],
  land: [[0, '#8A5034'], [1, '#5A2F20']],
  top: [
    // window on the town
    rect(24, 104, 84, 62, '#17323F', { rx: 2 }), rect(28, 108, 76, 54, '#F0906A'), rect(28, 108, 76, 20, '#D0657A'), circle(80, 134, 8, '#FFE3A3'),
    path('M28 162 V142 H40 V134 H54 V146 H62 V128 H76 V150 H86 V138 H104 V162Z', '#4A2F66'), ...[[43, 139], [48, 146], [66, 133], [70, 142], [66, 150], [90, 144], [97, 151], [33, 149]].map(([x, y]) => lit(x, y)),
    rect(64.6, 108, 2.4, 54, '#17323F'), rect(20, 100, 92, 4, '#C98A3A', { rx: 2 }),
    path('M22 104 H38 C38 126 34 142 26 170 H18 C20 146 22 126 22 104Z', '#F2B04A'), path('M110 104 H94 C94 126 98 142 106 170 H114 C112 146 110 126 110 104Z', '#F2B04A'), path('M30 104 H38 C38 126 34 142 26 170 H22 C30 142 31 126 30 104Z M94 104 H102 C101 126 102 142 110 170 H106 C98 142 94 126 94 104Z', '#D98A2B'),
    // pictures and a shelf
    rect(140, 110, 22, 26, '#F6F4EA'), rect(142.4, 112.4, 17.2, 21.2, '#F2B04A'), path('M142.4 133.6 V126 L149 119 L154 126 L157 123 L159.6 126 V133.6Z', '#C8412B'),
    rect(168, 116, 16, 16, '#F6F4EA'), rect(170, 118, 12, 12, '#7DB64B'), circle(176, 124, 3.4, '#F6F4EA'),
    rect(212, 124, 84, 3.6, '#C98A3A', { rx: 1 }),
    ...([[218, 16, 5, '#E4502F'], [223.6, 19, 4.4, '#F6F4EA'], [228.6, 14, 5, '#2F55D4'], [234.2, 17, 4, '#F2C230'], [238.8, 15, 5, '#8E3B6E']] as const).map(([x, h, w, c]) => rect(x, 124 - h, w, h, c)),
    path('M262 124 l-2 -9 h14 l-2 9Z', '#E98A4E'), path('M267 116 C258 114 256 106 257 102 C263 103 267 108 267 116Z M267 116 C276 114 279 107 278 103 C272 104 267 108 267 116Z M267 116 C263 108 264 100 267 97 C270 100 271 108 267 116Z', '#5FAE6B'), stroke('M260 127 C259 134 263 138 260 144 M274 127 C276 132 273 136 275 140', '#5FAE6B', 1.4), ...[[258.6, 134], [262.4, 139], [276, 133], [273, 138]].map(([x, y]) => circle(x, y, 2, '#5FAE6B')),
    // lamp
    circle(334, 126, 34, '#FFE3A3', { fillOpacity: 0.12 }), circle(334, 126, 21, '#FFE3A3', { fillOpacity: 0.16 }), stroke('M334 134 V194', '#17323F', 2.4), path('M326 112 H342 L350 134 H318Z', '#FFD98A'), path('M337 112 H342 L350 134 H341Z', '#F2B04A'),
    // floor
    rect(0, 188, 360, 28, '#8A5034'), rect(0, 185, 360, 3.6, '#17323F'),
    // sofa
    path('M140 192 V160 C140 152 145 148 152 148 H288 C295 148 300 152 300 160 V192Z', '#C8412B'), path('M220 148 H221.6 V176 H220Z', '#9E2F1D'), rect(136, 174, 168, 12, '#E4603F', { rx: 4 }), path('M128 192 V168 C128 158 146 158 146 168 V192Z M294 192 V168 C294 158 312 158 312 168 V192Z', '#B43622'),
    path('M152 156 l18 -3 l3 18 l-18 3Z', '#F2C230'), path('M270 154 l18 4 l-4 17 l-18 -4Z', '#2F8FA8'),
    sitting(192, 176, '#2F8A4B', '#2B3A67', '#8A5A3C'), sitting(246, 176, '#F6F4EA', '#5B3A78', '#A26A45', true),
    rect(182, 165, 20, 12, '#D9D6E0', { rx: 1.4 }), rect(180, 176, 24, 2.4, '#A9A6B2', { rx: 1 }), path('M240 160 h12 v7 h-12Z', '#E4502F'), stroke('M252 162 q3 1.6 0 3.6', '#E4502F', 1.4),
    // drinking water, and the cat
    at(28, 196, [rect(-12, -14, 24, 14, '#17323F', { rx: 2 }), path('M-9 -14 V-32 C-9 -36 -4 -36 -4 -40 H4 C4 -36 9 -36 9 -32 V-14Z', '#8FD0E8'), path('M-9 -26 H9 V-14 H-9Z', '#5FB0D3'), rect(-5, -42, 10, 3.4, '#2F55D4', { rx: 1 })]),
    at(112, 196, [path('M-10 0 C-12 -12 -6 -17 0 -17 C7 -17 9 -8 9 0Z', '#F2A04A'), circle(4, -19, 6, '#F2A04A'), path('M-1 -22 L0 -29 L5 -24Z M4 -24 L9 -28 L10 -20Z', '#F2A04A'), stroke('M-9 -2 C-20 -2 -20 -12 -15 -14', '#F2A04A', 3), circle(3, -19, 0.9, '#1C1A22'), circle(8, -19, 0.9, '#1C1A22'), stroke('M-6 -13 L-2 -14 M-8 -8 L-3 -9', '#D9802E', 1.6)]),
  ],
  foot: [
    stroke([-168, -120, -72, -24, 24, 72, 120, 168].map((x) => `M${180 + x} 0 L${180 + x * 1.7} ${FOOT}`).join(' '), '#4F291B', 1.3),
    // rug with a carrom board
    path('M66 48 H294 L336 100 H24Z', '#24506B'), path('M71 51 H289 L327 97 H33Z', '#F2B04A'), path('M75 54 H285 L319 94 H41Z', '#2F6E8A'),
    ...Array.from({ length: 12 }, (_, i) => stroke(`M${28 + i * 27.6} 100 V104`, '#F2B04A', 2)),
    shadow(180, 93, 70, 4), path('M134 54 H226 L246 90 H114Z', '#7A3B1E'), path('M114 90 H246 V94 H114Z', '#5A2A14'), path('M139 57.4 H221 L238 86.6 H122Z', '#EFC98A'),
    ...[[143.6, 60, 4.4], [216.4, 60, 4.4], [127.6, 83.4, 5.6], [232.4, 83.4, 5.6]].map(([x, y, r]) => el('ellipse', { cx: x, cy: y, rx: r, ry: r * 0.5, fill: '#3A1A12' })),
    stroke('M153 62 H207 M145 81.4 H215', '#B5472F', 1), el('ellipse', { cx: 180, cy: 71, rx: 13, ry: 6, fill: 'none', stroke: '#B5472F', strokeWidth: 1 }),
    ...coin(180, 71, '#C8321E'), ...coin(172, 69, '#2B2D38'), ...coin(188, 73, '#FFF8E6'), ...coin(184, 66.6, '#2B2D38'), ...coin(174, 74.6, '#FFF8E6'), ...coin(206, 67, '#2B2D38'), ...coin(152, 76, '#FFF8E6'),
    el('ellipse', { cx: 196, cy: 82.4, rx: 5, ry: 2.4, fill: '#8FD0E8' }),
    // snacks and chai
    at(82, 82, [shadow(0, 1, 17), path('M-17 -11 H17 C16 -2 9 1 0 1 C-9 1 -16 -2 -17 -11Z', '#E4502F'), ...[[-10, -13], [-4, -15], [3, -14.6], [9, -13], [-7, -17], [0, -19], [6, -17.4]].map(([x, y]) => circle(x, y, 3.8, x % 2 ? '#FFF3D0' : '#FBE08A')), rect(-17.6, -12.4, 35.2, 2.6, '#F2836A', { rx: 1.2 })]),
    ...chai(270, 78, 1), ...chai(290, 87, 1.05),
  ],
  look: WHITE_CARD,
};
