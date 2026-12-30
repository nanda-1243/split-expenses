/** A house full of lamps, fireworks over it, and a rangoli at the door. */
import { at, circle, path, rect, stroke, type PicNode } from '../node';
import { bulbs, diya, garland, spots } from './props';
import { WHITE_CARD, type Scene } from './scene';

const burst = (x: number, y: number, r: number, a: string, b: string, n = 14): PicNode[] => {
  const ray = (from: number, to: number, by: number) => Array.from({ length: n }, (_, i) => { const t = ((i + by) / n) * 2 * Math.PI; return `M${(x + from * Math.cos(t)).toFixed(1)} ${(y + from * Math.sin(t)).toFixed(1)} L${(x + to * Math.cos(t)).toFixed(1)} ${(y + to * Math.sin(t)).toFixed(1)}`; }).join(' ');
  return [circle(x, y, r * 1.25, a, { fillOpacity: 0.08 }), stroke(ray(r * 0.35, r * 0.82, 0), a, 1.4), stroke(ray(r * 0.98, r, 0), a, 2.6), stroke(ray(r * 0.3, r * 0.5, 0.5), b, 1.4), stroke(ray(r * 0.66, r * 0.67, 0.5), b, 2.2)];
};
const arch = (x: number, y: number, w: number, h: number, fill: string) => path(`M${x} ${y} V${y - h + w * 0.6} C${x} ${y - h + w * 0.2} ${x + w * 0.3} ${y - h + w * 0.16} ${x + w / 2} ${y - h} C${x + w * 0.7} ${y - h + w * 0.16} ${x + w} ${y - h + w * 0.2} ${x + w} ${y - h + w * 0.6} V${y}Z`, fill);
const lantern = (x: number, y: number, s: number, a: string, b: string): PicNode =>
  at(x, y, [stroke('M0 -40 V-16', '#0F0626', 1), circle(0, 0, 24, a, { fillOpacity: 0.16 }), path('M0 -16 L4.6 -5 L15 -5 L7 2 L10 13 L0 6.6 L-10 13 L-7 2 L-15 -5 L-4.6 -5Z', a), path('M0 -16 L4.6 -5 L0 0 L-4.6 -5Z M15 -5 L7 2 L0 0 L4.6 -5Z M10 13 L0 6.6 L0 0 L7 2Z M-10 13 L-7 2 L0 0 L0 6.6Z M-15 -5 L-4.6 -5 L0 0 L-7 2Z', b, { fillOpacity: 0.55 }), stroke('M-6 11 V24 M0 8 V26 M6 11 V24', a, 1.6)], s);
/** Half a rangoli: rings of petals that rise from the picture's lower edge. */
const petals = (n: number, r1: number, r2: number, w: number, by = 0) =>
  Array.from({ length: n }, (_, i) => {
    const a = Math.PI * (1 + (i + by) / (n - 1 + by * 2));
    const p = (r: number, t: number) => `${(180 + r * Math.cos(t)).toFixed(1)} ${(108 + r * Math.sin(t)).toFixed(1)}`;
    return `M${p(r1, a)} C${p(r1 + (r2 - r1) * 0.35, a - w)} ${p(r1 + (r2 - r1) * 0.75, a - w)} ${p(r2, a)} C${p(r1 + (r2 - r1) * 0.75, a + w)} ${p(r1 + (r2 - r1) * 0.35, a + w)} ${p(r1, a)}Z`;
  }).join(' ');

export const diwali: Scene = {
  id: 'diwali',
  name: 'Diwali lights',
  sky: [[0, '#150A33'], [0.55, '#34165F'], [1, '#8A2F6E']],
  land: [[0, '#3A1560'], [1, '#1B0A38']],
  top: [
    ...burst(302, 116, 25, '#FFD34D', '#FF8A5C'), ...burst(48, 124, 21, '#7FE3E0', '#F6F4EA'), ...burst(118, 108, 12, '#FF8FBE', '#FFD34D', 10), ...burst(240, 106, 10, '#A7F08A', '#F6F4EA', 10),
    ...[[18, 102], [82, 104], [158, 104], [196, 112], [270, 98], [346, 100], [342, 136], [14, 146], [84, 142]].map(([x, y], i) => circle(x, y, 0.8 + (i % 3) * 0.2, '#FFFFFF', { fillOpacity: 0.75 })),
    // the street behind
    path('M0 214 V166 H34 V156 H62 V170 H92 V160 H280 V152 H312 V166 H338 V158 H360 V214Z', '#4A1D66'), ...[[8, 174], [20, 174], [42, 164], [52, 176], [288, 160], [300, 172], [320, 174], [346, 166]].map(([x, y]) => rect(x, y, 5, 7, '#FFC861', { fillOpacity: 0.8 })),
    ...bulbs(0, 166, 34, 166, 2, 5, '#0F0626', ['#FFD34D', '#FF8FBE'], 1.3), ...bulbs(280, 152, 312, 152, 2, 5, '#0F0626', ['#7FE3E0', '#FFD34D'], 1.3), ...bulbs(338, 158, 362, 158, 2, 4, '#0F0626', ['#FF8FBE', '#FFD34D'], 1.3),
    // the house
    rect(98, 150, 164, 66, '#C8553D'), rect(126, 128, 108, 88, '#DB6A48'), rect(120, 124, 120, 6, '#F2B04A', { rx: 1 }), rect(92, 147, 34, 5, '#F2B04A', { rx: 1 }), rect(234, 147, 34, 5, '#F2B04A', { rx: 1 }), rect(126, 155, 108, 4, '#F2B04A'),
    ...[134, 160, 186, 212].flatMap((x) => [arch(x - 1, 154, 16, 22, '#8E2F24'), arch(x + 1, 154, 12, 18, '#FFE08A')]),
    arch(162, 197, 36, 36, '#8E2F24'), arch(165.6, 197, 28.8, 31, '#FFF0B0'), ...garland(163, 168, 197, 168, 3, 11, 1.9),
    ...[104, 132, 206, 238].flatMap((x) => [arch(x, 192, 20, 26, '#8E2F24'), arch(x + 2.4, 192, 15.2, 21, '#FFC861')]),
    // strings of light down the walls
    spots([126, 153, 180, 207, 234].flatMap((x) => [0, 1, 2, 3].map((i) => [x, 132 + i * 5.6])), 1.3, '#FFE79A'),
    ...[132, 148, 164, 180, 196, 212, 228].map((x) => diya(x, 124, 0.42)), ...[98, 112, 248, 262].map((x) => diya(x, 147, 0.42)),
    rect(0, 196, 360, 20, '#3A1560'), rect(150, 195, 60, 3, '#F2B04A'),
    ...[18, 44, 104, 128, 232, 256, 316, 342].map((x) => diya(x, 197, 0.62)),
    stroke('M94 153 H75 M266 153 H285', '#0F0626', 1.8), lantern(75, 176, 0.6, '#7FE3E0', '#FFFFFF'), lantern(285, 176, 0.6, '#FF6F91', '#FFE08A'),
  ],
  foot: [
    circle(180, 108, 76, '#FFD34D', { fillOpacity: 0.07 }),
    path(petals(9, 48, 74, 0.17), '#E0457B'), path(petals(9, 52, 69, 0.09), '#FFB3CC'), path(petals(8, 44, 70, 0.12, 0.5), '#2FA6A0'),
    circle(180, 108, 50, '#FFFFFF'), circle(180, 108, 47.6, '#F07C1A'), path(petals(9, 24, 46, 0.2), '#FFD34D'), path(petals(8, 26, 42, 0.1, 0.5), '#FFF3D0'),
    circle(180, 108, 26, '#FFFFFF'), circle(180, 108, 23.6, '#7A3BA8'), path(petals(6, 6, 22, 0.32), '#FF8FBE'), circle(180, 108, 9, '#FFD34D'),
    spots(Array.from({ length: 19 }, (_, i) => Math.PI * (1 + i / 18)).map((t) => [180 + 78 * Math.cos(t), 108 + 78 * Math.sin(t)]), 1.6, '#FFFFFF'),
    diya(52, 98, 1.5), diya(308, 98, 1.5), diya(18, 78, 0.95), diya(342, 78, 0.95), diya(88, 70, 0.8), diya(272, 70, 0.8),
    ...[[30, 46], [330, 44], [62, 40], [300, 36]].flatMap(([x, y]) => [circle(x, y, 1.4, '#FFE08A', { fillOpacity: 0.7 })]),
  ],
  look: { ...WHITE_CARD, card: '#FFFDF6', muted: '#5F5A66', rule: '#E9E1D3' },
};
