/**
 * What a scene is: the drawing behind the shared cost picture.
 *
 *      ┌──────────────┐ y = 0      sky, with `top` on it. The name and total are written over
 *      │ name, total  │            y 20 to 97, from x 22 as far as 338 for a long name: no moon,
 *      │              │            sun or cloud there, only the sky and small stars.
 *      │  the view    │ y ≈ 196    the card starts here (lower when the name takes two lines,
 *      │ ┌──────────┐ │            then all of `top` moves down with it)
 *      │ │ the card │ │ y = 214    sky ends, land begins; 14 is left free beside the card
 *      │ └──────────┘ │
 *      │ Shared from… │ foot y = 0 … FOOT   `foot`, with its own y from the card's lower edge.
 *      └──────────────┘            "Shared from Hisaab" stands at y 10 to 25, x 125 to 235.
 *
 * Everything is 360 wide. Draw with the helpers in node.ts and parts.ts: plain shapes only, no
 * filters, masks, clips or patterns, so every phone draws the same picture.
 *
 * To add one: a file here that exports a Scene, and a line in scenes/index.ts. The tests check the
 * rest: that the words can be read on it, and that nothing is drawn with a part the app doesn't have.
 */
import type { PicNode } from '../node';
import type { PicFont } from '../text';

/** Where the card starts, unless the heading moves it. */
export const CARD_TOP = 196;
/** Height of the drawing under the card. */
export const FOOT = 104;

export interface Scene {
  /** Kept on phones as the last choice: never change or reuse one. */
  id: string;
  /** Shown under its preview, in sentence case. */
  name: string;
  /** Colours from top to bottom, with their place from 0 to 1. */
  sky: [number, string][];
  land: [number, string][];
  top: PicNode[];
  foot: PicNode[];
  look: SceneLook;
  /** Draws the name and total its own way, like a station sign. Most scenes don't need it. */
  heading?: (name: string, total: string) => Heading;
  /** The address of the photo on it: someone's own (photo.ts), or one that comes with the app (photos.ts). */
  photo?: string;
}

export interface SceneLook {
  fonts: Record<'title' | 'bold' | 'semi' | 'body', PicFont>;
  /** The name and total. `titleOn` is what they stand on when that isn't the sky. */
  title: string;
  titleOn?: string;
  /** "Shared from Hisaab", on the land. */
  footText: string;
  card: string;
  text: string;
  muted: string;
  rule: string;
  /** "gets back" and "owes". */
  owed: string;
  owe: string;
}

export interface Heading {
  nodes: PicNode[];
  /** How much further down the view and the card start, for a name in two lines. */
  drop: number;
}

/** The white card most scenes use. Its figures are all equally wide, so columns line up. */
export const WHITE_CARD: SceneLook = {
  fonts: { title: 'FamiljenGrotesk-Bold', bold: 'FamiljenGrotesk-Bold', semi: 'FamiljenGrotesk-SemiBold', body: 'FamiljenGrotesk-Regular' },
  title: '#FFFFFF',
  footText: '#FFFFFF',
  card: '#FFFFFF',
  text: '#1C1A22',
  muted: '#625F6A',
  rule: '#E6E4EA',
  owed: '#1B7543',
  owe: '#C2351A',
};
