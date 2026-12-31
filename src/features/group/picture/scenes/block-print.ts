/** Indigo flowers stamped on cream, like block-printed cotton, on the Classic theme's cream. */
import { at, circle, path, rect, stroke, type PicNode } from '../node';
import { WHITE_CARD, type Scene } from './scene';

const INK = '#27407A';
const RED = '#8E2A22';

/** One flower of the border, 34 high. */
const flower = (x: number, y: number): PicNode =>
  at(x, y, [
    stroke('M0 0 V-16', INK, 1.4),
    path('M0 -3 C-9 -3 -13 -9 -12 -15 C-5 -14 -1 -10 0 -3Z M0 -3 C9 -3 13 -9 12 -15 C5 -14 1 -10 0 -3Z', INK),
    path('M0 -16 C-8 -18 -9 -25 -7 -29 C-3 -27 -1 -23 0 -16Z M0 -16 C8 -18 9 -25 7 -29 C3 -27 1 -23 0 -16Z M0 -16 C-4 -22 -3 -30 0 -34 C3 -30 4 -22 0 -16Z', INK),
    circle(0, -15, 2.2, RED),
  ]);
const border = (y: number): PicNode[] => [
  rect(0, y - 45, 360, 1.4, INK), rect(0, y - 42, 360, 0.7, INK), rect(0, y + 4, 360, 0.7, INK), rect(0, y + 6, 360, 1.4, INK),
  ...Array.from({ length: 10 }, (_, i) => flower(18 + i * 36, y - 2)),
  ...Array.from({ length: 11 }, (_, i) => path(`M${i * 36} ${y - 24} l3.4 5 l-3.4 5 l-3.4 -5Z`, INK)), ...Array.from({ length: 11 }, (_, i) => circle(i * 36, y - 31, 1.3, RED)),
];

export const blockPrint: Scene = {
  id: 'block-print',
  name: 'Block print',
  sky: [[0, '#F5EFDD'], [1, '#F5EFDD']],
  land: [[0, '#F5EFDD'], [1, '#F5EFDD']],
  top: border(170),
  foot: border(88),
  look: { ...WHITE_CARD, title: INK, footText: INK, card: '#FFFDF6', text: '#1F2A4A', muted: '#5C6178', rule: '#E8DFCB' },
};
