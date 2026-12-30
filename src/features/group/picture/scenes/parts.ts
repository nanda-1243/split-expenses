/** Things that stand in more than one scene. x, y is where they touch the ground, s their size (1 = as drawn). */
import { at, circle, el, path, rect, stroke, type PicNode } from '../node';
import { FOOT } from './scene';

export const pine = (x: number, y: number, s: number, a: string, b: string): PicNode =>
  at(x, y, [rect(-1.6, -5, 3.2, 6, '#4A2F22'), path('M0 -42 L9 -27 H5 L13 -15 H7 L16 -3 H-16 L-7 -15 H-13 L-5 -27 H-9Z', a), path('M0 -42 L9 -27 H5 L13 -15 H7 L16 -3 H0Z', b)], s);
export const cloud = (x: number, y: number, s: number, fill: string, op = 0.9): PicNode =>
  at(x, y, [path('M4 14 C-4 14 -4 3 5 3 C7 -6 21 -8 25 0 C32 -5 42 -1 41 6 C49 6 49 14 42 14Z', fill, { fillOpacity: op })], s);
export const bird = (x: number, y: number, s: number, c: string): PicNode => at(x, y, [stroke('M-6 -2 Q-3 -5 0 0 Q3 -5 6 -2', c, 1.3)], s);
export const tent = (x: number, y: number, s: number, a: string, b: string, inside: string): PicNode =>
  at(x, y, [path('M-20 0 L0 -26 L24 0Z', a), path('M0 -26 L24 0 H9Z', b), path('M0 -26 L9 0 H-7Z', inside), stroke('M0 -26 V-31', b, 1.4), path('M0 -32 L7 -29.5 L0 -27.5Z', '#FFFFFF')], s);

/** Little car with bags on the roof. */
export const car = (x: number, y: number, s: number): PicNode =>
  at(x, y, [
    el('ellipse', { cx: 0, cy: 1, rx: 36, ry: 2.6, fill: '#000000', fillOpacity: 0.22 }),
    rect(-17, -36, 13, 7, '#C97F06', { rx: 1.5 }), rect(-3, -39, 11, 10, '#2F55D4', { rx: 1.5 }), rect(9, -34, 8, 5, '#F2DDC4', { rx: 1.5 }),
    stroke('M-20 -28.5 H19', '#3A1A12', 1.6),
    path('M-22 -14 L-19 -26 Q-18.4 -28 -16 -28 H11 Q13.4 -28 14.6 -26 L21 -14Z', '#CF3A20'),
    path('M-18.5 -15 L-16.4 -24 Q-16 -25.4 -14.6 -25.4 H-4 V-15Z', '#CFE9F5'), path('M-1.6 -15 V-25.4 H10 Q11.4 -25.4 12 -24.4 L17 -15Z', '#CFE9F5'),
    path('M-31 -4 V-11 Q-31 -15 -27 -15 H22 Q33 -14.6 34 -8 V-4 Q34 -2 32 -2 H-29 Q-31 -2 -31 -4Z', '#E4502F'), path('M-31 -8 H34 V-4 Q34 -2 32 -2 H-29 Q-31 -2 -31 -4Z', '#B9331A'),
    circle(31, -10, 1.9, '#FFE9A8'), rect(-31.6, -12, 2.4, 3.6, '#FFB5A2', { rx: 0.8 }),
    ...[-18, 20].flatMap((cx) => [circle(cx, -2.5, 6.6, '#1C1A22'), circle(cx, -2.5, 3, '#D9D6E0')]),
  ], s);


export const pines = (spots: number[][], ...greens: [string, string][]): PicNode[] => spots.map(([x, y, s], i) => pine(x, y, s, ...greens[i % 2]));

/** A road along the bottom edge. */
export const road = (kerb: string): PicNode[] => [
  rect(0, FOOT - 40, 360, 26, '#3A4152'),
  rect(0, FOOT - 40, 360, 1.6, '#E9E6DA'),
  rect(0, FOOT - 15.6, 360, 1.6, '#E9E6DA'),
  ...Array.from({ length: 10 }, (_, i) => rect(6 + i * 38, FOOT - 28, 20, 2, '#F6D36B')),
  rect(0, FOOT - 14, 360, 14, kerb),
];

export const chai = (x: number, y: number, s: number): PicNode[] => [
  at(x, y, [path('M-8 -17 H8 L5.6 0 H-5.6Z', '#C7753A'), path('M-8 -17 H8 L7.4 -13 H-7.4Z', '#F2DDC4'), stroke('M-2 -21 q-3 -4 0 -7 t0 -6 M4 -21 q-3 -4 0 -7', '#FFFFFF', 1.2, { strokeOpacity: 0.4 })], s),
];

export const wheel = (cx: number, r: number) => [circle(cx, -r, r, '#1C1A22'), circle(cx, -r, r * 0.45, '#D9D6E0')];

export const autoRickshaw = (x: number, y: number, s: number): PicNode =>
  at(x, y, [
    el('ellipse', { cx: 0, cy: 1, rx: 32, ry: 2.4, fill: '#000000', fillOpacity: 0.25 }),
    path('M-28 -8 V-19 Q-28 -22 -25 -22 H16 L26 -14 Q28 -12 28 -8 V-5 H-28Z', '#2F8A4B'),
    path('M-28 -11 H28 V-5 H-28Z', '#226B39'),
    path('M-27 -20 V-32 Q-27 -38 -20 -38 H8 Q14 -38 17 -31 L21 -20Z', '#F2C230'),
    path('M-12 -20 V-33 H4 V-20Z', '#1C1A22', { fillOpacity: 0.75 }),
    path('M7 -20 V-33 H9 Q12 -33 14 -29 L17 -20Z', '#CFE9F5'),
    path('M-24 -22 V-31 Q-24 -34 -21 -34 H-15 V-22Z', '#D9A81E'),
    circle(26, -13, 1.8, '#FFF3C4'),
    ...wheel(-16, 5.4),
    ...wheel(20, 5),
  ], s);

export const scooter = (x: number, y: number, s: number): PicNode =>
  at(x, y, [
    el('ellipse', { cx: 0, cy: 1, rx: 20, ry: 2, fill: '#000000', fillOpacity: 0.25 }),
    path('M-18 -8 Q-18 -17 -8 -17 H0 L3 -8 H10 L13 -22 L16.5 -21 L14 -5 H-14 Q-18 -5 -18 -8Z', '#E4502F'),
    path('M-17 -18 H-1 Q1 -18 1 -16 H-17Z', '#3A1A12'),
    stroke('M13 -22 L10 -26 M13 -23 L17 -25', '#D9D6E0', 1.8),
    circle(16, -19, 1.7, '#FFF3C4'),
    ...wheel(-11, 4.8),
    ...wheel(14, 4.8),
    // rider
    path('M-10 -18 Q-12 -33 -4 -34 Q2 -34 2 -28 L10 -25 L9 -22.5 L-1 -24 V-19 L4 -18 L5 -8 H1 L-1 -14Z', '#2F55D4'),
    circle(-1.5, -39, 5, '#8A5A3C'),
    path('M-7 -39 Q-7 -45.4 -1.4 -45.4 Q4.4 -45.4 4.4 -39.6 H-1 V-37Z', '#F2C230'),
  ], s);
