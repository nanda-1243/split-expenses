/** Carts under coloured bulbs, and what they serve. */
import { at, circle, el, path, rect, stroke, type PicNode } from '../node';
import { chai } from './parts';
import { bulbs, person, shadow, steam } from './props';
import { FOOT, WHITE_CARD, type Scene } from './scene';

const awning = (x: number, y: number, w: number, a: string, b: string): PicNode[] => {
  const n = Math.round(w / 11);
  const k = w / n;
  return Array.from({ length: n }, (_, i) => {
    const [l, r] = [x + i * k, x + (i + 1) * k];
    const inset = (v: number) => x + w / 2 + (v - x - w / 2) * 0.88;
    return path(`M${inset(l).toFixed(1)} ${y} H${inset(r).toFixed(1)} L${r.toFixed(1)} ${y + 13} C${r.toFixed(1)} ${y + 18} ${l.toFixed(1)} ${y + 18} ${l.toFixed(1)} ${y + 13}Z`, i % 2 ? a : b);
  });
};
const cartWheel = (x: number, y: number, r: number): PicNode => at(x, y, [circle(0, 0, r, '#F2B04A'), circle(0, 0, r - 2, '#3B1C52'), stroke(`M${-r + 1} 0 H${r - 1} M0 ${-r + 1} V${r - 1} M${-r * 0.65} ${-r * 0.65} L${r * 0.65} ${r * 0.65} M${-r * 0.65} ${r * 0.65} L${r * 0.65} ${-r * 0.65}`, '#F2B04A', 1), circle(0, 0, 2, '#F2B04A')]);
const lamp = (x: number, y: number): PicNode[] => [circle(x, y, 17, '#FFE3A3', { fillOpacity: 0.12 }), circle(x, y, 9, '#FFE3A3', { fillOpacity: 0.2 }), circle(x, y, 3, '#FFF3D0')];
const cook = (x: number, y: number, shirt: string, cap: string): PicNode => at(x, y, [path('M-9 0 C-10 -14 -7 -18 0 -18 C7 -18 10 -14 9 0Z', shirt), circle(0, -23.4, 5, '#8A5A3C'), path('M-5.4 -24 C-6 -33 6 -33 5.4 -24Z', cap)]);

export const streetFood: Scene = {
  id: 'street-food',
  name: 'Street food night',
  sky: [[0, '#170F33'], [0.5, '#3B1C52'], [1, '#93375A']],
  land: [[0, '#7A2B49'], [1, '#431833']],
  top: [
    path('M0 214 V128 H26 V116 H58 V136 H84 V120 H118 V142 H146 V124 H176 V134 H214 V112 H250 V130 H284 V118 H320 V134 H360 V214Z', '#32184A'),
    ...Array.from({ length: 26 }, (_, i) => rect([6, 16, 34, 46, 92, 104, 154, 164, 222, 234, 292, 306, 330][i % 13], (i < 13 ? 128 : 142) + (i % 3) * 4, 4.4, 6, '#FFC861', { fillOpacity: i % 4 === 0 ? 0.8 : 0.22 })),
    ...bulbs(-4, 100, 176, 104, 10, 11, '#12091F', ['#FFD34D', '#FF7A59', '#7FE3C4', '#FF9EC4']), ...bulbs(176, 104, 364, 98, 10, 11, '#12091F', ['#FFD34D', '#FF7A59', '#7FE3C4', '#FF9EC4']),
    rect(0, 192, 360, 24, '#7A2B49'), rect(0, 192, 360, 2, '#93375A'),
    // tea stall
    ...lamp(68, 150), cook(56, 170, '#F6F4EA', '#2F8FA8'), stroke('M63 157 L72 148', '#8A5A3C', 3), path('M70 142 h8 l-1 7 h-6Z', '#C3CAD6'), stroke('M76 149 C80 156 80 160 80 166', '#D9955A', 1.6), path('M76 164 h9 l-1 6 h-7Z', '#E9EDF2'),
    stroke('M28 192 V136 M106 192 V136', '#7A4A2B', 2.6), ...awning(20, 124, 94, '#2F8FA8', '#FFF3E0'),
    rect(24, 170, 86, 20, '#22707F'), rect(22, 167, 90, 4, '#C98A3A', { rx: 1 }), ...[34, 50, 66, 82, 98].map((x) => path(`M${x} 174 l6 6 l-6 6 l-6 -6Z`, '#F2B04A')),
    path('M30 167 V160 C30 154 44 154 44 160 V167Z', '#A9B2C2'), rect(33, 153, 8, 2.4, '#6F7889', { rx: 1 }), stroke('M44 161 L49 157', '#A9B2C2', 2.4), steam(38, 150), ...[90, 97, 104].map((x) => path(`M${x - 2.6} 160 h5.2 l-0.8 7 h-3.6Z`, '#D9955A')),
    // chaat cart
    ...lamp(196, 150), ...lamp(286, 150), cook(240, 168, '#E4502F', '#FFF3E0'), stroke('M233 156 L222 162 M247 156 L256 161', '#8A5A3C', 3),
    stroke('M176 190 V134 M308 190 V134', '#7A4A2B', 2.8), ...awning(164, 119, 156, '#E4502F', '#FFF3E0'),
    rect(168, 166, 148, 20, '#A8321F'), rect(164, 162.6, 156, 4.4, '#F2B04A', { rx: 1 }), rect(172, 170, 140, 12, '#C8412B'), ...[182, 198, 214, 230, 246, 262, 278, 294].map((x, i) => circle(x + 3, 176, 4, i % 2 ? '#F2B04A' : '#FFF3E0')),
    path('M188 163 C188 158 228 158 228 163Z', '#2B2D38'), path('M192 159.6 C200 154.6 216 154.6 224 159.6Z', '#E8B45A'), steam(202, 152), steam(212, 151),
    rect(260, 146, 34, 16.6, '#CFE9F5', { fillOpacity: 0.35 }), ...[[266, 159], [273, 159], [280, 159], [287, 159], [269.6, 153.4], [276.6, 153.4], [283.6, 153.4], [273, 148], [280, 148]].map(([x, y]) => circle(x, y, 3.5, '#E8B45A')), rect(260, 145, 34, 1.6, '#C3CAD6'),
    cartWheel(192, 192, 9.4), cartWheel(292, 192, 9.4),
    // hungry people
    person(134, 196, 1.02, { top: '#F2C230', legs: '#2F3E73', arms: 'M4 -16 L10 -14' }), path('M141 180.6 h9 l-2 3 h-5Z', '#FFF3E0'), person(151, 196, 0.98, { top: '#3FA08A', long: true, legs: '#8A3355', robe: true, arms: 'M-4 -16 L-8 -18' }),
    person(334, 196, 1.02, { top: '#7F7BD6', legs: '#17112B', arms: 'M-4 -16 L-10 -15' }), path('M319 178.6 h9 l-2 3 h-5Z', '#FFF3E0'), person(352, 196, 0.7, { top: '#FF9EC4', legs: '#2F3E73' }),
  ],
  foot: [
    rect(0, 62, 360, 42, '#8D95A5'), rect(0, 62, 360, 4, '#C3CAD6'), rect(0, 66, 360, 2, '#6F7889'), stroke('M20 80 H96 M140 98 H210 M270 78 H330', '#A5ADBC', 1.6),
    // masala dosa on a banana leaf
    at(92, 84, [
      shadow(0, 9, 66, 5), path('M-70 2 C-50 -14 46 -16 72 -2 C50 14 -48 16 -70 2Z', '#3F8A4B'), stroke('M-66 2 C-30 -2 30 -4 68 -2', '#7DB64B', 1.4),
      path('M-52 -4 C-54 -15 -46 -18 -40 -17 L30 -21 C37 -21 38 -10 32 -8 L-42 2 C-48 3 -52 1 -52 -4Z', '#E2A24A'), path('M-52 -4 C-52 0 -48 3 -42 2 L32 -8 C35 -9 36 -12 35.6 -15 L-46 -4Z', '#C27F2C'), el('ellipse', { cx: -46, cy: -7.6, rx: 5, ry: 8, fill: '#F6D08A' }), el('ellipse', { cx: -46, cy: -7.4, rx: 2.8, ry: 5, fill: '#F2C230' }), stroke('M-30 -13 L-18 -14 M-8 -16 L6 -17 M12 -12 L22 -13 M-22 -6 L-8 -8', '#F6D08A', 1.4),
      ...([[44, -4, '#FFFFFF'], [57, 0, '#5E9A3A']] as const).flatMap(([x, y, c]) => [path(`M${x - 8} ${y - 4} H${x + 8} C${x + 7} ${y + 4} ${x - 7} ${y + 4} ${x - 8} ${y - 4}Z`, '#D9DEE7'), el('ellipse', { cx: x, cy: y - 4, rx: 8, ry: 2.4, fill: c })]),
    ]),
    // samosas and jalebi
    at(212, 84, [
      shadow(0, 7, 36, 4), el('ellipse', { cx: 0, cy: 3, rx: 38, ry: 7, fill: '#FFF3E0' }), el('ellipse', { cx: 0, cy: 2, rx: 29, ry: 4.6, fill: '#E9D5B5' }),
      ...[[-28, 3], [-14, 4], [-21, -7]].flatMap(([x, y]) => [path(`M${x} ${y} L${x + 9} ${y - 16} L${x + 20} ${y}Z`, '#E2A24A'), path(`M${x + 9} ${y - 16} L${x + 20} ${y} H${x + 12}Z`, '#C27F2C')]),
      ...[[13, -1], [24, 0], [19, -7]].flatMap(([x, y]) => [el('ellipse', { cx: x, cy: y, rx: 8, ry: 5, fill: 'none', stroke: '#FF9A2E', strokeWidth: 2.8 }), el('ellipse', { cx: x, cy: y, rx: 3.4, ry: 2, fill: 'none', stroke: '#F07C1A', strokeWidth: 2.2 })]),
    ]),
    ...chai(278, 86, 1.25), ...chai(300, 92, 1.25),
    at(332, 90, [shadow(0, 1, 13), path('M-14 -13 H14 C13 -3 7 0 0 0 C-7 0 -13 -3 -14 -13Z', '#7DB64B'), ...[[-7, -14], [2, -15], [9, -13.4], [-2, -19]].map(([x, y]) => circle(x, y, 5, '#E8B45A')), ...[[-7, -16], [2, -17], [-2, -21]].map(([x, y]) => circle(x, y, 1.6, '#5E9A3A'))]),
    rect(0, FOOT - 3, 360, 3, '#6F7889'),
  ],
  look: { ...WHITE_CARD, card: '#1C1326', text: '#FBF4EA', muted: '#CFC3D3', rule: '#45364F', owed: '#7FE3A4', owe: '#FF9E94' },
};
