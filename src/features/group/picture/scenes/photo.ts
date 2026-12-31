/**
 * Someone's own photo as the background: seen across the top, with the name and total along its
 * lower edge, and again under the card. It darkens towards the words, enough for white letters on a
 * photo of snow, so any photo will do.
 */
import { el, fade, rect, type PicNode } from '../node';
import { wrap } from '../text';
import { CARD_TOP, FOOT, WHITE_CARD, type Heading, type Scene } from './scene';

export const PHOTO_ID = 'photo';

const INK = '#0B0D12';
/** How far the photo goes on behind the card, where it fades away beside it. Little at the top: a wide photo is cut less at its sides. */
const TUCK = { top: 16, foot: 44 };
/** How much lower the card starts than under a drawn view, to leave the photo room. */
const ROOM = 96;

/** Cut to fill the space, never stretched. The middle of a tall photo is where the people are. */
const photo = (href: string, y: number, height: number, part: 'Mid' | 'Max') => el('image', { href, x: 0, y, width: 360, height, preserveAspectRatio: `xMidY${part} slice` });
/** Darkness over the photo, as [y, how dark]. */
const shade = (id: string, stops: [number, number][]): PicNode[] => {
  const [top, bottom] = [stops[0][0], stops[stops.length - 1][0]];
  return [
    el('defs', {}, [fade(id, stops.map(([y, dark]): [number, string, number] => [(y - top) / (bottom - top), INK, dark]))]),
    rect(0, top, 360, bottom - top, `url(#${id})`),
  ];
};

const heading = (href: string) => (name: string, total: string): Heading => {
  const { title, semi } = WHITE_CARD.fonts;
  const x = 22;
  const fits = (s: number, lines: number) => wrap(name, title, s, 360 - 2 * x).length <= lines;
  const size = [34, 29, 25].find((s) => fits(s, 1)) ?? [25, 21].find((s) => fits(s, 2)) ?? 21;
  const lines = wrap(name, title, size, 360 - 2 * x, 2);
  const drop = ROOM + (lines.length - 1) * (size + 3);
  const card = CARD_TOP + drop;
  const last = card - 43;
  const first = last - (lines.length - 1) * (size + 3);
  const label = first - size * 0.86 - 7;
  const say = (text: string, y: number, fontSize: number, fontFamily: string) => el('text', { x, y, fontFamily, fontSize, fill: WHITE_CARD.title }, text);
  return {
    drop,
    nodes: [
      photo(href, 0, card + TUCK.top, 'Mid'),
      ...shade('photo-top', [[label - 92, 0], [label - 50, 0.2], [label - 11, 0.6], [card - 12, 0.72], [card + TUCK.top, 1]]),
      say('Cost per member', label, 13.5, semi),
      ...lines.map((s, i) => say(s, first + i * (size + 3), size, title)),
      say(`Group total ${total}`, card - 18, 16.5, semi),
    ],
  };
};

/** The background made of the photo at this address on the phone. */
export const photoScene = (href: string): Scene => ({
  id: PHOTO_ID,
  name: 'Your photo',
  photo: href,
  sky: [[0, INK], [1, INK]],
  land: [[0, INK], [1, INK]],
  top: [],
  foot: [photo(href, -TUCK.foot, FOOT + TUCK.foot, 'Max'), ...shade('photo-foot', [[-TUCK.foot, 1], [0, 0.72], [27, 0.6], [56, 0.2], [90, 0], [FOOT, 0]])],
  look: WHITE_CARD,
  heading: heading(href),
});
