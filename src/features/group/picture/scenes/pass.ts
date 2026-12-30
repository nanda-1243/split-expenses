/** Two motorbikes on a high pass, prayer flags and a white stupa. */
import { at, circle, path, rect, stroke, type PicNode } from '../node';
import { cloud, road } from './parts';
import { hang, shadow } from './props';
import { FOOT, WHITE_CARD, type Scene } from './scene';

const FLAGS = ['#2F55D4', '#FFFFFF', '#D9362B', '#2F9A57', '#F6C230'];
const flags = (x1: number, y1: number, x2: number, y2: number, sag: number, n: number): PicNode[] => {
  const h = hang(x1, y1, x2, y2, sag, n);
  return [stroke(h.wire, '#F6F4EA', 0.9), ...h.points.map(([x, y], i) => path(`M${x - 4} ${y - 0.6} H${x + 4} L${x + 3.4 + (i % 3)} ${y + 9} H${x - 4 + (i % 2)}Z`, FLAGS[i % 5]))];
};
const tyre = (cx: number) => [circle(cx, -10, 10, '#1C1A22'), circle(cx, -10, 6.8, '#B9B6C2'), circle(cx, -10, 5.4, '#4A4752'), circle(cx, -10, 1.8, '#D9D6E0')];
const motorbike = (x: number, y: number, s: number, paint: string, dark: string, jacket: string, helmet: string): PicNode =>
  at(x, y, [
    shadow(0, 1, 34), ...tyre(-20), ...tyre(20),
    stroke('M20 -10 L12.5 -31', '#D9D6E0', 2.2), stroke('M-20 -10 L-6 -13 L8 -13', '#5C5966', 2.6), stroke('M-3 -8 H-29', '#C9C6D2', 2.8),
    rect(-6, -19, 13, 11, '#6B6875', { rx: 2 }), stroke('M-5 -16 H6 M-5 -13 H6', '#A9A6B2', 1),
    stroke('M-32 -13 C-31 -22 -21 -24 -13 -20', dark, 2.8), stroke('M29 -17 C26 -23 17 -23 13 -19', dark, 2.4),
    path('M-4 -21 C-2 -31 12 -32 16 -24 L13 -20 H-2Z', paint), path('M-3 -23.5 C2 -26 10 -26 15.6 -24.6 L13 -20 H-3Z', dark),
    path('M-25 -26 C-18 -28 -8 -28 -3 -24 L-4 -20 H-22Z', '#3A1A12'),
    // bags
    rect(-33, -36, 14, 10, '#C97F06', { rx: 2 }), rect(-31, -42, 10, 7, '#2F55D4', { rx: 2 }), rect(-28, -24, 13, 12, '#8A5A33', { rx: 2 }), rect(-28, -19, 13, 2, '#5A3421'),
    circle(16, -28, 2.8, '#FFF3C4'), stroke('M12.5 -31 L7 -35', '#D9D6E0', 2),
    // rider
    stroke('M-11 -26 L4 -23 L2 -9 H6', '#2B2D42', 5), path('M-17 -25 C-19 -41 -13 -48 -5 -47 C0 -46 1 -42 0 -38 L-5 -24Z', jacket), stroke('M-5 -42 L0 -34 L8 -35', jacket, 4.4), circle(8.4, -35, 2.2, '#1C1A22'),
    circle(-2.6, -53, 6.8, helmet), path('M-1 -56 H4 C5 -53 4.6 -51 3.4 -50 H-1Z', '#1C2B44'), path('M-9.2 -55 C-7 -60 0 -61 3 -57 L-9 -53Z', '#FFFFFF', { fillOpacity: 0.35 }),
  ], s);
const peak = (d: string, light: string, shade: string, side: string) => [path(d, light), path(side, shade)];

export const pass: Scene = {
  id: 'pass',
  name: 'Mountain ride',
  sky: [[0, '#0F3A86'], [0.48, '#2A6BBC'], [0.8, '#A5D3EE'], [1, '#D8ECF3']],
  land: [[0, '#7A5034'], [1, '#432C20']],
  top: [
    cloud(236, 99, 0.7, '#FFFFFF', 0.55), cloud(296, 92, 0.5, '#FFFFFF', 0.4),
    ...peak('M0 164 L34 134 L58 150 L100 110 L136 144 L166 124 L206 160 L252 114 L300 150 L338 108 L360 124 V214 H0Z', '#A48DB0', '#8D769D', 'M100 110 L136 144 L130 214 H112 L104 150Z M252 114 L300 150 L290 214 H266 L256 150Z M338 108 L360 124 V214 H350 L340 146Z'),
    path('M100 110 L117 126 L109 125 L102 132 L95 124 L86 125Z M252 114 L269 127 L260 128 L253 135 L246 127 L237 128Z M338 108 L354 119 L346 121 L339 128 L332 121 L325 121Z', '#FFFFFF'),
    ...peak('M0 180 L44 152 L98 174 L146 148 L206 178 L262 148 L312 170 L360 146 V214 H0Z', '#C48D5B', '#A9733F', 'M44 152 L98 174 L86 214 H60 L50 172Z M146 148 L206 178 L190 214 H160 L150 170Z M262 148 L312 170 L300 214 H276 L266 170Z'),
    // a road up the slope
    stroke('M200 198 C250 190 276 188 262 182 C248 177 216 180 220 173 C224 167 252 171 262 165', '#54464A', 3.4),
    // monastery
    at(58, 172, [rect(-26, -14, 22, 18, '#FFF8EA'), rect(-10, -23, 24, 27, '#FFFFFF'), rect(10, -12, 20, 16, '#F2E6D2'), rect(-26, -16, 22, 3.6, '#A8321F'), rect(-10, -26, 24, 4.4, '#A8321F'), rect(10, -14, 20, 3.4, '#A8321F'), path('M-4 -26 L2 -33 L8 -26Z', '#F2B733'), ...[[-21, -8], [-13, -8], [-5, -17], [1, -17], [7, -17], [-5, -9], [7, -9], [15, -7], [22, -7]].map(([x, y]) => rect(x, y, 2.8, 4.4, '#5A2F1E'))]),
    path('M0 200 C50 184 120 190 190 192 C250 194 310 186 360 184 V214 H0Z', '#7A5034'), path('M0 198 C50 186 120 191 190 193 S310 190 360 187 L360 191 C310 194 250 199 190 198 S50 190 0 203Z', '#54464A'),
    // stupa
    at(316, 190, [
      rect(-22, -7, 44, 9, '#EFE6D8'), rect(-18, -13, 36, 7, '#FFFFFF'), rect(-14.5, -18, 29, 6, '#F6EFE4'), rect(-18, -9, 36, 1.8, '#C8412B'),
      path('M-11 -18 C-16 -36 16 -36 11 -18Z', '#FFFFFF'), path('M4 -30.6 C12.6 -29 13 -24 11 -18 H6Z', '#E4DACB'), rect(-5, -37, 10, 6, '#F6EFE4'), path('M-4 -37 L-1.6 -57 H1.6 L4 -37Z', '#F2B733'), circle(0, -59, 2.6, '#F2B733'), path('M-2.6 -24 C-2.6 -29 2.6 -29 2.6 -24 V-19 H-2.6Z', '#A8321F'),
    ]),
    ...flags(-4, 106, 316, 134, 11, 26), ...flags(316, 134, 366, 112, 6, 5),
    motorbike(128, 196, 0.56, '#C8321E', '#8E1F10', '#F2C230', '#F6F4EA'), motorbike(190, 197, 0.56, '#2F8A4B', '#1D6334', '#2F55D4', '#E4502F'),
  ],
  foot: [
    path(`M0 40 C40 24 74 44 110 38 C170 26 220 46 270 32 S340 26 360 30 V${FOOT} H0Z`, '#5C3D29'),
    ...road('#38241A'),
    // milestone and bend sign
    at(304, 66, [shadow(0, 1, 15), path('M-12 0 V-22 C-12 -36 12 -36 12 -22 V0Z', '#FFFFFF'), path('M-12 -18 V-22 C-12 -36 12 -36 12 -22 V-18Z', '#F6C230'), rect(-7, -13, 14, 2.4, '#1C1A22', { rx: 1 }), rect(-5, -8, 10, 2.4, '#1C1A22', { rx: 1 })]),
    at(48, 66, [stroke('M0 0 V-24', '#D9D6E0', 2.2), path('M0 -50 L17 -21 H-17Z', '#D9362B'), path('M0 -43 L11.4 -24 H-11.4Z', '#FFFFFF'), stroke('M-2.6 -26 V-31 C-2.6 -35 3 -35 3 -31 V-29', '#1C1A22', 2)]),
    ...[[18, 64, 9], [88, 65, 6], [342, 65, 11], [262, 65, 5]].map(([x, y, w]) => path(`M${x - w} ${y} L${x - w * 0.7} ${y - w * 0.8} L${x} ${y - w} L${x + w * 0.8} ${y - w * 0.6} L${x + w} ${y}Z`, '#7E5A41')),
    motorbike(172, FOOT - 19, 0.92, '#C8321E', '#8E1F10', '#F2C230', '#F6F4EA'),
  ],
  look: WHITE_CARD,
};
