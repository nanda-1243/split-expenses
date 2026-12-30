/** Biryani, samosas and chai under a string of lights. */
import { at, circle, el, path, rect, stroke } from '../node';
import { chai } from './parts';
import { FOOT, WHITE_CARD, type Scene } from './scene';

const TABLE = FOOT - 44;
const bulb = (x: number, y: number) => [circle(x, y + 5, 11, '#FFD98A', { fillOpacity: 0.16 }), circle(x, y + 5, 4.4, '#FFE3A3'), rect(x - 1.8, y - 1.6, 3.6, 3.4, '#4A1A0E', { rx: 0.8 })];

export const feast: Scene = {
  id: 'feast',
  name: 'Dinner table',
  sky: [[0, '#5E1F17'], [0.6, '#A8472A'], [1, '#D97B3C']],
  land: [[0, '#7A2E1D'], [1, '#4A1A0E']],
  top: [
    stroke('M0 104 Q90 134 180 108 T360 104', '#4A1A0E', 1.6),
    ...[[18, 109], [54, 117], [90, 118.5], [126, 116], [162, 111], [198, 104.5], [234, 99], [270, 96], [306, 97], [342, 101]].flatMap(([x, y]) => bulb(x, y)),
    // a table for everyone: handi, plates, samosas, chai
    rect(0, 184, 360, 52, '#6B2917'),
    rect(0, 180, 360, 7, '#8F3B22'),
    path('M150 138 H214 C221 160 210 181 198 181 H166 C154 181 143 160 150 138Z', '#D98A2B'),
    path('M188 138 H214 C221 160 210 181 198 181 H188Z', '#B66C18'),
    rect(145, 132, 74, 7, '#F3B451', { rx: 1.5 }),
    path('M166 132 C168 119 196 119 198 132Z', '#F3B451'),
    circle(182, 119, 3.8, '#D98A2B'),
    ...[172, 184, 194].map((x, i) => stroke(`M${x} ${112 - i} q-4 -5 0 -9 t0 -8`, '#FFFFFF', 1.4, { strokeOpacity: 0.35 })),
    el('ellipse', { cx: 96, cy: 178, rx: 33, ry: 4.6, fill: '#F2DDC4' }),
    ...[[76, 176], [94, 176], [84, 165]].flatMap(([x, y]) => [path(`M${x} ${y} l9 -14 l11 14Z`, '#E2A24A'), path(`M${x + 9} ${y - 14} l11 14 h-8Z`, '#C27F2C')]),
    ...[246, 270, 294].flatMap((x) => chai(x, 181, 1)),
    el('ellipse', { cx: 40, cy: 178, rx: 18, ry: 3.6, fill: '#F2DDC4' }),
    path('M26 177 C28 163 52 163 54 177Z', '#6FA354'),
    path('M326 181 V152 Q326 146 331 146 H343 Q348 146 348 152 V181Z', '#8FD0E8', { fillOpacity: 0.75 }),
    rect(326, 162, 22, 19, '#CFE9F5', { rx: 1 }),
  ],
  foot: [
    // banana leaf plates in a row at the foot
    rect(0, TABLE, 360, FOOT - TABLE, '#6B2917'),
    rect(0, TABLE - 4, 360, 7, '#8F3B22'),
    ...[62, 180, 298].map((x) =>
      at(x, TABLE - 6, [
        el('ellipse', { cx: 0, cy: 0, rx: 40, ry: 6, fill: '#3F7A33' }),
        stroke('M-36 0 H36', '#6FA354', 1.2),
        path('M-16 -1 C-14 -14 8 -14 10 -1Z', '#FFF3E0'),
        circle(17, -4, 4, '#E0A526'),
        circle(25, -3, 3, '#C8321E'),
        circle(-24, -3, 3.6, '#7D3B1E'),
      ]),
    ),
    ...[116, 244].flatMap((x) => chai(x, TABLE - 3, 0.9)),
  ],
  look: WHITE_CARD,
};
