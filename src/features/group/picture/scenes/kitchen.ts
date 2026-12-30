/** The kitchen shelf in the morning: steel tins, the cooker whistling, vegetables from the market. */
import { at, circle, el, path, rect, stroke, type PicNode } from '../node';
import { shadow } from './props';
import { WHITE_CARD, type Scene } from './scene';

const tin = (x: number, y: number, w: number, h: number): PicNode[] => [
  rect(x, y - h, w, h, '#C3CAD6', { rx: 1.6 }), rect(x + w * 0.16, y - h, w * 0.16, h, '#F1F4F8'), rect(x + w * 0.74, y - h, w * 0.26, h, '#9EA7B8', { rx: 1.4 }),
  rect(x - 1, y - h - 2.6, w + 2, 4.6, '#DDE2EA', { rx: 1.4 }), rect(x - 1, y - h + 0.8, w + 2, 1.2, '#8E97A8'), rect(x + w / 2 - 2.4, y - h - 5, 4.8, 2.6, '#8E97A8', { rx: 1 }),
];
const jar = (x: number, y: number, h: number, c: string): PicNode[] => [rect(x, y - 20, 12, 20, '#FFFFFF', { rx: 2.4, fillOpacity: 0.75 }), rect(x + 1.2, y - h, 9.6, h - 1.2, c, { rx: 1.4 }), rect(x + 0.6, y - 24, 10.8, 4.6, '#A8321F', { rx: 1.2 })];
const tomato = (x: number, y: number, r: number): PicNode[] => [circle(x, y, r, '#DE3B26'), circle(x - r * 0.35, y - r * 0.35, r * 0.28, '#F58A73'), path(`M${x} ${y - r * 0.7} l${-r * 0.6} ${-r * 0.3} l${r * 0.5} 0 l${r * 0.1} ${-r * 0.5} l${r * 0.3} ${r * 0.5} l${r * 0.5} 0Z`, '#3F8A4B')];
const onion = (x: number, y: number, r: number): PicNode[] => [path(`M${x} ${y - r * 1.5} C${x + r * 0.2} ${y - r} ${x + r} ${y - r * 0.8} ${x + r} ${y} C${x + r} ${y + r} ${x - r} ${y + r} ${x - r} ${y} C${x - r} ${y - r * 0.8} ${x - r * 0.2} ${y - r} ${x} ${y - r * 1.5}Z`, '#B8487A'), stroke(`M${x - r * 0.4} ${y - r * 0.6} C${x - r * 0.8} ${y} ${x - r * 0.4} ${y + r * 0.5} ${x - r * 0.2} ${y + r * 0.6}`, '#E08FB2', 1)];

export const kitchen: Scene = {
  id: 'kitchen',
  name: 'Kitchen shelf',
  sky: [[0, '#FFF1CE'], [1, '#FFE2A8']],
  land: [[0, '#B0442C'], [1, '#7E2B1C']],
  top: [
    stroke('M0 146 H360 M0 164 H360 M0 182 H360 M20 146 V164 M60 146 V164 M100 146 V164 M140 146 V164 M180 146 V164 M220 146 V164 M260 146 V164 M300 146 V164 M340 146 V164 M40 164 V182 M80 164 V182 M120 164 V182 M160 164 V182 M200 164 V182 M240 164 V182 M280 164 V182 M320 164 V182', '#F4CB86', 1.2),
    // ladles on a rail
    rect(14, 108, 108, 2.6, '#8A5A33', { rx: 1.2 }), ...[26, 48, 70, 94, 110].map((x) => stroke(`M${x} 109 q3 3 0 5`, '#8A5A33', 1.4)),
    stroke('M26 114 V136', '#9EA7B8', 2.2), path('M18 135 H34 C34 146 18 146 18 135Z', '#9EA7B8'), stroke('M48 114 V134', '#9EA7B8', 2.2), circle(48, 141, 8, '#C3CAD6'), ...[[45, 139], [51, 139], [48, 143], [44, 143.6], [52, 143.6]].map(([x, y]) => circle(x, y, 1, '#6F7889')),
    stroke('M70 114 V128', '#8A5A33', 2.6), path('M65 128 H75 L76 145 H64Z', '#C3CAD6'), stroke('M94 114 V124', '#3A3440', 2.6), circle(94, 135, 11, '#3A3440'), circle(94, 135, 7.6, '#5A5362'), stroke('M110 114 V142', '#C98A3A', 2.6), el('ellipse', { cx: 110, cy: 143, rx: 4, ry: 6, fill: '#C98A3A' }),
    // shelf
    rect(142, 138, 204, 4.4, '#8A5A33', { rx: 1 }), path('M156 142 v7 l7 -7Z M326 142 v7 l7 -7Z', '#6B4224'),
    ...tin(148, 138, 25, 34), ...tin(177, 138, 21, 27), ...tin(202, 138, 17, 21),
    // pickle jar
    path('M227 138 C223 131 223 122 229 118 H247 C253 122 253 131 249 138Z', '#FFF8EA'), path('M229 118 C229 110 247 110 247 118 L249 121 H227Z', '#8E3B1E'), rect(233, 108, 10, 4, '#8E3B1E', { rx: 1.6 }), path('M242 138 C247 131 247 124 244 121 H249 C253 125 252 133 249 138Z', '#E8DAC0'),
    ...jar(259, 138, 15, '#C8321E'), ...jar(274, 138, 12, '#F2B52A'), ...jar(289, 138, 17, '#8A5A2B'), ...jar(304, 138, 10, '#5E8A3A'),
    path('M324 138 l-2 -11 h17 l-2 11Z', '#2F8FA8'), path('M330.5 128 C320 126 318 118 319 113 C326 114 330 119 330.5 128Z M330.5 128 C341 126 344 119 343 114 C336 115 331 119 330.5 128Z M330.5 128 C326 118 327 110 330.5 107 C334 110 335 118 330.5 128Z', '#4F9A4B'),
    // counter
    rect(0, 192, 360, 24, '#5A4038'), rect(0, 190, 360, 5, '#7C5C50'),
    // rotis and the rolling pin
    at(52, 190, [el('ellipse', { cx: 0, cy: -2.4, rx: 26, ry: 3.6, fill: '#C98A4E' }), rect(-26, -3, 52, 3, '#A86C36', { rx: 1.4 }), ...[0, 1, 2, 3].map((i) => el('ellipse', { cx: i % 2 ? 1 : -1, cy: -6 - i * 2.4, rx: 18, ry: 3, fill: i % 2 ? '#F3D9A6' : '#E3BE82' })), circle(-6, -14, 1.6, '#B98246'), circle(5, -13.4, 1.8, '#B98246')]),
    stroke('M268 186 L300 183', '#D9A565', 7), stroke('M260 186.8 L267 186.1 M301 182.9 L308 182.2', '#A86C36', 3.4),
    at(-58, 0, [
      // stove
      rect(156, 181, 150, 9, '#C3CAD6', { rx: 2 }), rect(156, 186, 150, 4, '#8E97A8', { rx: 1.6 }), circle(196, 186, 2.6, '#3A3440'), circle(266, 186, 2.6, '#3A3440'), rect(172, 178, 44, 3, '#3A3440'), rect(244, 178, 44, 3, '#3A3440'), path('M182 178 q2 -5 4 0 q2 -5 4 0 q2 -5 4 0 q2 -5 4 0 q2 -5 4 0 q2 -5 4 0Z', '#3F86E0'),
      // cooker
      path('M174 175 V153 H214 V175 C214 177 212 178 210 178 H178 C176 178 174 177 174 175Z', '#D3D9E3'), rect(180, 154, 6, 23, '#F6F8FB'), path('M205 153 H214 V175 C214 177 212 178 210 178 H205Z', '#A9B2C2'), path('M171 153 C171 146 180 144 194 144 C208 144 217 146 217 153Z', '#BAC2D0'), rect(171, 152, 46, 3, '#8E97A8'), rect(192, 137, 4.4, 8, '#3A3440', { rx: 1 }), rect(214, 150, 26, 5, '#3A3440', { rx: 2.4 }),
      ...[[190, 134], [197, 131]].map(([x, y]) => stroke(`M${x} ${y} q-5 -5 0 -9 t0 -9`, '#FFFFFF', 2.6)),
      // kadai
      path('M244 160 H290 C290 172 280 178 267 178 C254 178 244 172 244 160Z', '#3A3440'), el('ellipse', { cx: 267, cy: 160, rx: 23, ry: 4.4, fill: '#54495A' }), el('ellipse', { cx: 267, cy: 160.4, rx: 19.6, ry: 3.4, fill: '#E88A1C' }), ...[[258, 160], [266, 161.6], [275, 160]].map(([x, y]) => circle(x, y, 1.8, '#5E9A3A')), stroke('M240 160 h5 M289 160 h5', '#3A3440', 3), stroke('M270 159 L281 147', '#8E97A8', 2.2),
    ]),
    // oil
    path('M322 190 V166 C322 160 327 160 327 154 V148 H333 V154 C333 160 338 160 338 166 V190Z', '#F6D36B'), rect(326, 144, 8, 5, '#C8321E', { rx: 1 }), rect(322, 171, 16, 10, '#FFF8EA'), circle(330, 176, 3, '#F2A02A'),
  ],
  foot: [
    rect(0, 72, 360, 32, '#5E2015'), rect(0, 72, 360, 2, '#8E3B28'), ...[[36, 28], [108, 28], [180, 28], [252, 28], [324, 28]].map(([x]) => stroke(`M${x} 74 L${180 + (x - 180) * 1.35} 104`, '#7E3222', 1.4)), rect(0, 88, 360, 1.4, '#7E3222'),
    // gas cylinder
    at(328, 92, [shadow(0, 1, 18), path('M-15 0 V-38 C-15 -46 15 -46 15 -38 V0Z', '#D9362B'), path('M6 -43.4 C12 -42.6 15 -41 15 -38 V0 H6Z', '#A92319'), rect(-10, -52, 20, 3, '#A92319', { rx: 1.4 }), stroke('M-8 -50 V-43 M8 -50 V-43', '#A92319', 2.4), rect(-2.6, -49, 5.2, 7, '#E8BC4C'), rect(-15, -30, 30, 2, '#A92319'), rect(-16, -3, 32, 3.4, '#8E1F16', { rx: 1 })]),
    // cloth bag with greens
    at(66, 94, [shadow(0, 1, 30), path('M-16 -42 C-26 -58 -14 -66 -8 -56 C-8 -70 6 -70 6 -56 C14 -66 24 -56 15 -42Z', '#4F9A4B'), path('M-6 -42 C-10 -58 0 -64 4 -54 C10 -62 16 -52 10 -42Z', '#6FB95B'), stroke('M18 -42 L30 -66 M12 -42 L22 -70', '#8FB04A', 3),
      path('M-28 0 L-24 -43 H24 L28 0Z', '#F0D9A8'), path('M12 0 L10 -43 H24 L28 0Z', '#DBBE84'), stroke('M-14 -42 C-14 -60 12 -60 12 -42', '#A8713A', 2.6), path('M-25.4 -26 H25.6 L26.6 -15 H-26.6Z', '#C8412B'), ...[-18, -6, 6, 18].map((x) => path(`M${x} -24.6 l4 4 l-4 4 l-4 -4Z`, '#F6D36B'))]),
    // basket of vegetables
    at(196, 94, [
      shadow(0, 1, 50), path('M-40 -28 C-48 -44 -34 -52 -26 -42 C-22 -50 -10 -46 -14 -30Z', '#6B2F7E'), path('M-34 -45 l2 -7 l4 0 l0 8 l5 3 l-14 2Z', '#4F9A4B'), stroke('M-37 -40 q-2 6 1 11', '#9A5BB0', 1.8),
      ...onion(-10, -33, 9), ...onion(34, -31, 8), ...tomato(6, -36, 9.6), ...tomato(22, -34, 8.6), ...tomato(12, -27, 8), ...onion(-22, -26, 7.6),
      stroke('M30 -38 C38 -46 44 -44 50 -52 M36 -32 C44 -38 48 -36 55 -42', '#3F9A3B', 3.4),
      path('M-48 -24 H48 L38 0 H-38Z', '#C98A3A'), stroke('M-45.4 -17.6 H45.4 M-42.6 -11 H42.6 M-40 -4.6 H40', '#A86C28', 1.6), stroke(Array.from({ length: 11 }, (_, i) => `M${-40 + i * 8} -23 L${-32 + i * 6.4} 0`).join(' '), '#E0AA5C', 1.4), rect(-51, -27, 102, 5, '#E0AA5C', { rx: 2.4 }),
    ]),
    // potatoes that rolled out
    ...[[262, 92, 9, 6.4], [276, 95, 7.6, 5.6], [128, 96, 8, 5.8]].flatMap(([x, y, a, b]) => [shadow(x, y + b, a, 1.6), el('ellipse', { cx: x, cy: y, rx: a, ry: b, fill: '#D3A35F' }), circle(x - 2, y - 1.6, 0.9, '#A87A3C'), circle(x + 3, y + 1, 0.8, '#A87A3C')]),
  ],
  look: { ...WHITE_CARD, title: '#4A2013', rule: '#ECE3D6' },
};
