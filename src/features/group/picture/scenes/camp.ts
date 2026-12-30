/** Friends around a fire under the stars. */
import { at, circle, path, rect, stroke, type PicNode } from '../node';
import { pine, tent } from './parts';
import { FOOT, WHITE_CARD, type Scene } from './scene';

const stars = [[24, 122, 1], [52, 104, 0.7], [96, 118, 0.9], [138, 106, 0.6], [176, 122, 1], [276, 104, 0.9], [340, 22, 1], [348, 96, 0.8], [330, 118, 0.6], [352, 60, 0.7], [160, 136, 0.7], [240, 128, 0.6]];
const friend = (x: number, shirt: string, flip = 1): PicNode => at(x, FOOT - 24, [path(`M${-6 * flip} 0 Q${-9 * flip} -15 0 -16 Q${7 * flip} -15 ${6 * flip} -5 L${13 * flip} -4 V0Z`, shirt), circle(0, -21, 5, '#8A5A3C'), path('M-5 -22 Q-5 -27 0 -27 Q5 -27 5 -22 Q0 -25 -5 -22Z', '#17112B'), stroke(`M${2 * flip} -11 L${11 * flip} -9`, '#8A5A3C', 2.4)]);

export const camp: Scene = {
  id: 'camp',
  name: 'Night camp',
  sky: [[0, '#0A1130'], [0.55, '#25306F'], [1, '#6A4C93']],
  land: [[0, '#131A3E'], [1, '#0C1128']],
  top: [
    ...stars.map(([x, y, r]) => circle(x, y, r, '#FFFFFF', { fillOpacity: 0.55 + r * 0.4 })),
    circle(304, 54, 30, '#FFF3D0', { fillOpacity: 0.1 }), path('M310 34 A21 21 0 1 0 325 62 A17 17 0 0 1 310 34Z', '#FFF3D0'),
    stroke('M262 92 L238 105', '#FFFFFF', 1.3, { strokeOpacity: 0.8 }),
    path('M0 176 L44 142 L78 162 L126 120 L166 156 L206 138 L246 160 L292 122 L326 150 L360 136 V216 H0Z', '#3A3A7E'),
    path('M126 120 L142 134 L134 137 L126 131 L116 139 L108 135Z M292 122 L306 134 L298 137 L291 131 L283 137 L277 134Z', '#C7CBEF'),
    path('M0 190 C60 168 120 180 180 176 S300 170 360 178 V216 H0Z', '#1C2456'),
    ...[[14, 192, 0.8], [32, 190, 0.6], [330, 190, 0.8], [350, 194, 0.95], [310, 188, 0.55]].map(([x, y, s]) => pine(x, y, s, '#141B45', '#10163A')),
    rect(0, 200, 360, 40, '#131A3E'),
  ],
  foot: [
    path(`M0 20 C70 2 150 18 210 10 S320 0 360 12 V${FOOT} H0Z`, '#1B2450'),
    ...[[16, 60, 1.15], [46, 52, 0.8], [330, 52, 0.85], [352, 62, 1.2]].map(([x, y, s]) => pine(x, y, s, '#101742', '#0C1235')),
    path(`M0 ${FOOT - 34} C90 ${FOOT - 46} 250 ${FOOT - 44} 360 ${FOOT - 34} V${FOOT} H0Z`, '#0F1638'),
    circle(196, FOOT - 34, 62, '#FF9A3C', { fillOpacity: 0.08 }), circle(196, FOOT - 34, 40, '#FF9A3C', { fillOpacity: 0.12 }),
    tent(92, FOOT - 30, 1.5, '#F3A712', '#C06A10', '#FFE9A8'), tent(292, FOOT - 32, 1.3, '#E4502F', '#A32A12', '#FFD98A'),
    friend(160, '#2F55D4'), friend(232, '#3F7A33', -1), friend(252, '#B83A78', -1),
    at(196, FOOT - 22, [stroke('M-11 0 L11 -5 M-11 -5 L11 0', '#6B3E22', 3.4), path('M0 -30 C9 -20 12 -14 9 -7 Q6 -2 0 -2 Q-6 -2 -9 -7 C-12 -14 -5 -17 0 -30Z', '#FF7A1C'), path('M0 -19 C6 -13 6 -9 4.6 -6 Q3 -3 0 -3 Q-3 -3 -4.6 -6 C-6 -10 -2 -12 0 -19Z', '#FFD34D')]),
  ],
  look: { ...WHITE_CARD, footText: '#DADDF5', card: '#FFFDF6', muted: '#5F5A66', rule: '#E7E1D3' },
};
