/** Bottle green and gold, framed like the cover of an old account book, in the Classic theme's colours. */
import { circle, path, rect, stroke, type PicNode } from '../node';
import { quietHeading } from './calm';
import { FOOT, WHITE_CARD, type Scene } from './scene';

const GREEN = '#1D4A38';
const GOLD = '#DDBE7A';

/** The corners of the frame, at y; `d` is 1 for the upper ones and -1 for the lower. */
const corners = (y: number, d: number): PicNode[] => [
  stroke(`M5.5 ${y + 16 * d} C14 ${y + 16 * d} 22 ${y + 8 * d} 22 ${y} H338 C338 ${y + 8 * d} 346 ${y + 16 * d} 354.5 ${y + 16 * d}`, GOLD, 1.2),
  ...[9, 351].map((x) => circle(x, y + 3 * d, 2, GOLD)),
];
const divider = (y: number, w: number): PicNode[] => [stroke(`M${180 - w} ${y} H170 M190 ${y} H${180 + w}`, GOLD, 1), path(`M180 ${y - 4.5} L185 ${y} L180 ${y + 4.5} L175 ${y}Z`, GOLD), circle(167, y, 1.3, GOLD), circle(193, y, 1.3, GOLD)];

export const gilt: Scene = {
  id: 'gilt',
  name: 'Green and gold',
  sky: [[0, GREEN], [1, GREEN]],
  land: [[0, GREEN], [1, GREEN]],
  top: [],
  foot: [
    // the frame's sides run up past any height; the heading covers what is above its corners
    ...[5.5, 354.5].map((x) => rect(x - 0.6, -9000, 1.2, 9000 + FOOT - 25, GOLD)),
    ...divider(54, 74),
    ...corners(FOOT - 9, -1),
  ],
  look: { ...WHITE_CARD, title: '#F8EFD9', footText: '#EAD9AE', card: '#FBF8EE', text: '#22251F', muted: '#605D50', rule: '#E8DDC4' },
  heading: quietHeading({ ink: '#F8EFD9', soft: GOLD, middle: true, lift: 48, y: 40, behind: (more) => [rect(0, 0, 360, 25, GREEN), ...corners(9, 1), ...divider(122 + more, 74)] }),
};
