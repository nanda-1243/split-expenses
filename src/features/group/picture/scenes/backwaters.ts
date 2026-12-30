/** A houseboat on the backwaters, early in the morning. */
import { at, circle, el, path, rect, stroke, type PicNode } from '../node';
import { bird } from './parts';
import { coconutPalm, person } from './props';
import { WHITE_CARD, type Scene } from './scene';

const lotus = (x: number, y: number, s: number): PicNode =>
  at(x, y, [path('M0 0 C-14 -2 -17 -9 -17 -12 C-10 -12 -5 -8 0 0Z M0 0 C14 -2 17 -9 17 -12 C10 -12 5 -8 0 0Z', '#D9508A'), path('M0 0 C-9 -5 -10 -14 -8 -18 C-3 -14 0 -8 0 0Z M0 0 C9 -5 10 -14 8 -18 C3 -14 0 -8 0 0Z', '#EE7FAE'), path('M0 0 C-6 -8 -4 -18 0 -22 C4 -18 6 -8 0 0Z', '#F9B4CF')], s);
const pad = (x: number, y: number, w: number): PicNode => path(`M${x} ${y} L${x + w} ${y - w * 0.13} C${x + w * 0.8} ${y + w * 0.42} ${x - w * 0.8} ${y + w * 0.42} ${x - w} ${y} C${x - w * 0.8} ${y - w * 0.42} ${x + w * 0.5} ${y - w * 0.42} ${x + w * 0.86} ${y - w * 0.27}Z`, '#4FA065');

export const backwaters: Scene = {
  id: 'backwaters',
  name: 'Backwaters',
  sky: [[0, '#0D4654'], [0.46, '#217A7A'], [0.66, '#93C6A2'], [0.76, '#F8E3A6'], [1, '#F8E3A6']],
  land: [[0, '#2F8C84'], [1, '#0E4650']],
  top: [
    circle(104, 140, 36, '#FFF6D0', { fillOpacity: 0.22 }), circle(104, 140, 18, '#FFF8DC'),
    bird(170, 116, 0.8, '#FFFFFF'), bird(184, 109, 0.65, '#FFFFFF'), bird(156, 107, 0.6, '#FFFFFF'),
    path('M0 166 V154 C30 148 60 152 96 154 C150 150 200 156 240 152 C290 146 330 152 360 148 V166Z', '#4E9D80'),
    ...[[70, 158, 0.42, 1], [136, 158, 0.5, -1], [152, 159, 0.4, 1], [206, 158, 0.46, 1], [330, 158, 0.55, -1], [350, 158, 0.44, 1]].map(([x, y, s, l]) => coconutPalm(x, y, s, l, '#3F8E72', '#34795F', '#3F6E58')),
    rect(0, 163, 360, 54, '#2F8C84'), rect(0, 163, 360, 5, '#A9D3AE'), rect(0, 168, 360, 6, '#5DAF9C'),
    ...[[84, 172, 38], [90, 178, 24], [96, 184, 16]].map(([x, y, w]) => rect(x, y, w, 2, '#FFF6D0', { rx: 1, fillOpacity: 0.6 })),
    // near bank
    path('M0 214 V170 C16 168 34 172 44 180 C50 186 40 192 26 194 C14 196 6 204 0 214Z', '#1E6A4C'), coconutPalm(14, 178, 1.05, 1), coconutPalm(28, 182, 0.7, 1), coconutPalm(4, 180, 0.8, -1),
    // houseboat
    path('M150 195 C190 201 280 201 322 194 L312 204 H164Z', '#1C5F5B', { fillOpacity: 0.55 }),
    path('M160 186 V166 C160 153 168 149 180 149 H196 V186Z', '#A8713A'),
    path('M186 186 V156 C186 140 197 134 212 134 H270 C286 134 296 142 296 157 V186Z', '#D19C57'),
    ...[206, 226, 246, 266].map((x) => rect(x + 4.5, 134.6, 1.6, 50, '#B27E3E')),
    stroke('M190 146 H293 M187 156 H296', '#B27E3E', 1.2), path('M196 136 C214 127 268 127 286 137 C270 136 212 135 196 136Z', '#B27E3E'),
    ...[194, 214.5, 234.5, 254.5, 274].map((x) => path(`M${x} 180 V167 C${x} 161 ${x + 13} 161 ${x + 13} 167 V180Z`, '#4A2A1C')),
    ...[214.5, 254.5].map((x) => path(`M${x} 180 V167 C${x} 161 ${x + 5} 162 ${x + 5} 163 C${x + 5} 170 ${x + 3} 176 ${x} 180Z`, '#FFF3E0')),
    path('M165 182 V168 C165 160 171 157 178 157 H183 V182Z', '#4A2A1C'),
    person(174, 184, 0.72, { top: '#E4502F' }),
    person(306, 183, 0.86, { top: '#FFF3E0', legs: '#F6F4EA', robe: true, arms: 'M4 -16 L10 -20' }), stroke('M318 144 L312 200', '#6E4329', 1.6),
    path('M130 164 C140 178 156 183 178 183 H290 C312 183 328 177 338 160 C340 176 330 192 312 197 H160 C140 192 130 180 130 164Z', '#4A2A1C'),
    path('M136 175 C146 185 160 188 178 188 H290 C312 188 326 183 335 173 L333 178 C324 188 310 192 290 192 H178 C160 192 146 188 137 179Z', '#D9A441'),
  ],
  foot: [
    stroke('M22 16 q8 -4 16 0 t16 0 M296 10 q8 -4 16 0 t16 0 M250 40 q7 -3 14 0 t14 0 M20 58 q7 -3 14 0 t14 0 M190 92 q8 -4 16 0 t16 0', '#6FB9AC', 1.5, { strokeOpacity: 0.55 }),
    // a small boat on its way to market
    at(136, 72, [
      el('ellipse', { cx: 0, cy: 6, rx: 62, ry: 4, fill: '#08333B', fillOpacity: 0.5 }),
      stroke('M-26 -30 L-46 10', '#C99A5B', 2),
      path('M-32 -2 C-34 -20 -28 -24 -22 -24 C-16 -24 -13 -19 -12 -2Z', '#F6F4EA'), stroke('M-24 -20 L-30 -21', '#8A5A3C', 2.6), circle(-22, -28.6, 4.6, '#8A5A3C'), path('M-33 -30 C-28 -39 -16 -39 -11 -30Z', '#E8BC6A'),
      path('M4 -4 C2 -14 10 -17 16 -14 C20 -20 30 -18 32 -12 C40 -14 42 -8 41 -3Z', '#5E9A3A'), ...[[10, -9], [17, -10], [24, -10], [32, -8]].map(([x, y]) => el('ellipse', { cx: x, cy: y, rx: 4, ry: 4.6, fill: '#7DB64B' })),
      path('M-66 -14 C-52 -3 -34 -2 0 -2 C34 -2 56 -4 70 -16 C66 0 52 7 34 7 H-32 C-50 7 -62 -2 -66 -14Z', '#5A3421'), path('M-60 -7 C-44 1 40 2 64 -8 L60 -3 C40 5 -42 5 -56 -3Z', '#C98A3A'),
    ]),
    pad(276, 84, 24), pad(326, 74, 18), pad(318, 98, 28), pad(238, 98, 16), pad(26, 96, 26), pad(66, 102, 15),
    lotus(286, 81, 1), lotus(330, 95, 1.15), lotus(30, 93, 0.95),
  ],
  look: WHITE_CARD,
};
