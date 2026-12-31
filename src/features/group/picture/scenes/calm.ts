/** What the calm scenes share: a quieter way to set the name and the total, close above the card or framed. */
import { el, stroke, type PicNode } from '../node';
import type { PicFont } from '../text';
import { wrap } from '../text';
import type { Heading } from './scene';

interface Set {
  /** The name and the total. */
  ink: string;
  /** "Cost per member". */
  soft: string;
  /** In the middle, not on the left. */
  middle?: boolean;
  /** How much higher the card starts than under a drawn view (0: at y 196). */
  lift?: number;
  /** Where "Cost per member" stands. */
  y?: number;
  /** A rule of this colour between the name and the total; the total then stands at both ends of its line. */
  rule?: string;
  /** Drawn behind the words; `more` is the height that a second line of the name adds. */
  behind?: (more: number) => PicNode[];
}

const TITLE: PicFont = 'FamiljenGrotesk-Bold';
const SEMI: PicFont = 'FamiljenGrotesk-SemiBold';

export const quietHeading = ({ ink, soft, middle, lift = 0, y = 32, rule, behind }: Set) => (name: string, total: string): Heading => {
  const edge = middle ? 34 : 22;
  const fits = (s: number, lines: number) => wrap(name, TITLE, s, 360 - 2 * edge).length <= lines;
  const size = [30, 27, 24].find((s) => fits(s, 1)) ?? [23, 20].find((s) => fits(s, 2)) ?? 20;
  const lines = wrap(name, TITLE, size, 360 - 2 * edge, 2);
  const first = y + 9 + size * 0.84;
  const more = (lines.length - 1) * (size + 3);
  const last = first + more;
  const say = (text: string, at: number, fontSize: number, font: PicFont, fill: string, textAnchor = middle ? 'middle' : 'start', x = middle ? 180 : edge) =>
    el('text', { x, y: at, fontFamily: font, fontSize, fill, textAnchor }, text);
  return {
    drop: more - lift,
    nodes: [
      ...(behind?.(more) ?? []),
      say('Cost per member', y, 13, SEMI, soft),
      ...lines.map((s, i) => say(s, first + i * (size + 3), size, TITLE, ink)),
      ...(rule
        ? [stroke(`M${edge} ${last + 14} H${360 - edge}`, rule, 1), say('Group total', last + 36, 14, SEMI, soft), say(total, last + 36, 17, TITLE, ink, 'end', 360 - edge)]
        : [say(`Group total ${total}`, last + 25, 15.5, SEMI, ink)]),
    ],
  };
};
