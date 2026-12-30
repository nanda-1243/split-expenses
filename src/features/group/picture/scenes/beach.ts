/** Sunset at sea, a shack under the palms, and the sand at your feet. */
import { at, circle, el, path, rect, stroke } from '../node';
import { bird } from './parts';
import { bulbs, coconutPalm, shadow } from './props';
import { FOOT, WHITE_CARD, type Scene } from './scene';

const shore = (y: number) => `M0 ${y} C40 ${y - 7} 80 ${y + 5} 130 ${y - 1} C180 ${y - 7} 230 ${y - 6} 280 ${y + 3} C310 ${y + 6} 340 ${y + 2} 360 ${y - 3} V${FOOT} H0Z`;

export const beach: Scene = {
  id: 'beach',
  name: 'Beach at sunset',
  sky: [[0, '#3A1D5C'], [0.44, '#8E2F63'], [0.66, '#E4644A'], [0.76, '#FBBB62'], [1, '#FBBB62']],
  land: [[0, '#1F5578'], [1, '#17486A']],
  top: [
    circle(206, 152, 52, '#FFE3A0', { fillOpacity: 0.13 }), circle(206, 152, 37, '#FFE3A0', { fillOpacity: 0.2 }), circle(206, 152, 23, '#FFF0C4'),
    path('M18 122 C40 114 60 118 84 121 C100 118 112 122 122 125 H30 C24 125 20 124 18 122Z', '#F39A78', { fillOpacity: 0.55 }),
    path('M250 108 C266 102 284 105 304 107 C314 105 322 108 328 111 H258 C254 111 252 110 250 108Z', '#F39A78', { fillOpacity: 0.45 }),
    bird(150, 120, 0.8, '#5B2450'), bird(163, 113, 0.6, '#5B2450'), bird(138, 111, 0.55, '#5B2450'),
    path('M0 162 V146 C18 137 44 139 62 147 C80 152 96 158 108 162Z', '#5F2B5E'),
    path('M40 142 L41.4 122 H45.6 L47 142Z', '#FFF3EA'), rect(41, 127, 5, 4, '#D9432F'), rect(40.6, 134, 5.8, 4, '#D9432F'), rect(41.4, 117, 4.2, 5, '#FFD98A'), path('M40.4 117 L43.5 113 L46.6 117Z', '#5F2B5E'),
    rect(0, 161, 360, 60, '#1F5578'), rect(0, 161, 360, 7, '#7A5B7D'), rect(0, 168, 360, 8, '#3F587C'),
    ...[[163, 46, 0.95], [168.4, 32, 0.85], [174, 40, 0.75], [180, 22, 0.65], [186, 30, 0.5]].map(([y, w, o]) => rect(206 - w / 2, y, w, 2.2, '#FFD08A', { rx: 1.1, fillOpacity: o })),
    // fishing boat
    at(112, 180, [
      path('M2 -8 V-46 C20 -36 26 -20 27 -9Z', '#F6B93B'), path('M2 -8 V-46 C10 -34 13 -20 13 -9Z', '#F9D06C'), stroke('M2 -4 V-48', '#3A1D3F', 1.6),
      path('M-30 -13 C-20 -4 20 -4 34 -16 C32 -4 26 2 18 3 H-16 C-24 2 -29 -5 -30 -13Z', '#3A1D3F'), path('M-26 -7 C-14 -1 18 -1 30 -9 L29 -6 C18 1 -14 1 -24.6 -4Z', '#E4502F'),
      circle(-13, -17, 3, '#6B3F2A'), path('M-17.6 -6 C-18 -13 -16 -14 -13 -14 C-10 -14 -8 -13 -8.4 -6Z', '#FFF3EA'),
    ]),
    // the shack on its strip of sand
    path('M226 203 C256 190 300 183 360 180 V206 C320 210 262 210 226 203Z', '#D79A61'), path('M236 200 C262 189 304 183 360 179 V203 C320 206 266 206 236 200Z', '#F0C186'),
    coconutPalm(334, 188, 1.18, -1, '#1C6B4C', '#124E39'), coconutPalm(350, 190, 0.8, 1, '#1C6B4C', '#124E39'), coconutPalm(258, 196, 0.66, -1, '#1C6B4C', '#124E39'),
    at(292, 194, [
      stroke('M-19 0 V-26 M19 0 V-26', '#5A3020', 2), rect(-21, -14, 42, 14, '#A9482C'), rect(-23, -16, 46, 3.4, '#F2DDC4', { rx: 1 }), ...[-14, -7, 0, 7, 14].map((x) => rect(x - 0.6, -12.6, 1.2, 12.6, '#8A3520')),
      path('M-29 -25 L-15 -42 H15 L29 -25Z', '#D9A04F'), path('M-29 -25 L-15 -42 H-5 L-11 -25Z', '#C0853A'), path('M15 -42 L29 -25 H11 L5 -42Z', '#C0853A'),
      circle(-4, -23, 3, '#8A5A3C'), path('M-9 -16 C-9 -20 -7 -20.6 -4 -20.6 C-1 -20.6 1 -20 1 -16Z', '#2F8FA8'), path('M8 -23 h5 l-0.8 7 h-3.4Z', '#FFE3A3'),
    ]),
    ...bulbs(258, 166, 292, 156, 6, 5, '#5A3020', ['#FFE3A3'], 1.5),
  ],
  foot: [
    stroke('M20 9 q8 -4 16 0 t16 0 M286 13 q8 -4 16 0 t16 0', '#5F9DB8', 1.6, { strokeOpacity: 0.8 }),
    path(shore(43), '#CDE9EC'), path(shore(48), '#D39A63'), path(shore(56), '#F0C489'),
    // towel, umbrella, slippers
    path('M50 94 L66 80 H130 L120 94Z', '#2F8FA8'), path('M62 94 L77 80 H84 L70 94Z M88 94 L101 80 H108 L97 94Z', '#F6F4EA'),
    stroke('M78 90 L95.5 34', '#F6F4EA', 2.4),
    at(93, 44, [
      path('M-38 8 C-36 -22 26 -30 40 -6 C26 -10 -20 -4 -38 8Z', '#E4502F'),
      path('M-23 3 C-26 -12 -12 -20 -4 -19 C-8 -14 -10 -8 -8 -1.4Z', '#F6F4EA'), path('M8 -5 C8 -12 4 -18 -1 -19.4 C12 -21 24 -14 25 -7.4Z', '#F6F4EA'), circle(-3, -19, 2, '#F6B93B'),
    ]),
    at(158, 92, [shadow(0, 0, 11), path('M-9 -8 C-9 -16 9 -16 9 -8 C9 -2 5 0 0 0 C-5 0 -9 -2 -9 -8Z', '#5E9A3A'), el('ellipse', { cx: 0, cy: -11.6, rx: 6.4, ry: 2.2, fill: '#FFF8E6' }), stroke('M2 -11 L7 -24 L11 -25', '#E4502F', 1.7)]),
    // sandcastle and a crab
    at(296, 90, [
      shadow(0, 1, 30), path('M-28 0 L-23 -16 H23 L28 0Z', '#D39A63'), rect(-22, -28, 11, 13, '#DDA870'), rect(11, -28, 11, 13, '#DDA870'), rect(-8, -34, 16, 20, '#E2B07A'),
      ...[-22, -15, 11, 18].map((x) => rect(x, -31, 4, 4, '#DDA870')), ...[-8, -2, 4].map((x) => rect(x, -37, 4, 4, '#E2B07A')), path('M-4 0 V-7 C-4 -12 4 -12 4 -7 V0Z', '#9A6238'),
      stroke('M0 -37 V-49', '#7A4A2B', 1.4), path('M0 -49 L12 -45.6 L0 -42Z', '#E4502F'),
    ]),
    at(226, 95, [stroke('M-9 -1 L-13 2 M-8 -4 L-14 -4 M9 -1 L13 2 M8 -4 L14 -4 M-7 -7 L-11 -12 M7 -7 L11 -12', '#C23B22', 1.6), el('ellipse', { cx: 0, cy: -4, rx: 9, ry: 5.4, fill: '#E4502F' }), circle(-12, -13.4, 2.9, '#E4502F'), circle(12, -13.4, 2.9, '#E4502F'), circle(-3, -10, 1.7, '#FFFFFF'), circle(3, -10, 1.7, '#FFFFFF'), circle(-3, -10, 0.8, '#1C1A22'), circle(3, -10, 0.8, '#1C1A22')]),
    ...[[18, 84], [196, 80], [346, 97], [262, 74]].map(([x, y]) => circle(x, y, 1.3, '#D39A63')),
  ],
  look: WHITE_CARD,
};
