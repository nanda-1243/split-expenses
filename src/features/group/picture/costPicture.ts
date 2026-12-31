/**
 * The "Cost per member" table as a picture for the group's chat: a drawn scene, and the same rows,
 * words and figures as the text version (spendingShare.ts) on a plain card over it.
 *
 * Everything is worked out here, as data, before anything is drawn (see node.ts). Sizes are in
 * units of a phone's width (360), so 16 is as big as 16 on a phone screen.
 */
import { formatMoney } from '../../../domain/money';
import { balanceNote, depositNote, type MemberSpendingRow } from '../spendingShare';
import { at, el, fade, rect, type PicNode } from './node';
import { CARD_TOP, FOOT, type Heading, type Scene } from './scenes/scene';
import { textWidth, wrap, type PicFont } from './text';

export interface CostPictureInput {
  groupName: string;
  rows: MemberSpendingRow[];
  totalMinor: number;
  currency: string;
}

export interface CostPicture {
  width: number;
  height: number;
  /** Size of the image file, in pixels. */
  pixels: { width: number; height: number };
  nodes: PicNode[];
  /** The address of the photo in it, if it has one. */
  photo?: string;
}

/** Past this a picture gets too tall to read in a chat, and the text goes instead. */
export const MAX_PICTURE_ROWS = 40;

const PHONE = 360;
/** Up to this many members the picture is a phone's width; past it, wide, with a line per member. */
const PHONE_ROWS = 10;
const MARGIN = 14;
const PAD = 16;
const GAP = 14;

export function costPicture(input: CostPictureInput, scene: Scene): CostPicture {
  const { currency } = input;
  const { look } = scene;
  const f = look.fonts;
  const money = (v: number) => formatMoney(v, currency);
  const line = (x: number, y: number, text: string, font: PicFont, fontSize: number, fill: string, textAnchor: 'start' | 'end' = 'start') =>
    el('text', { x, y, fontFamily: font, fontSize, fill, textAnchor }, text);

  const rows = input.rows.map((r) => ({
    name: r.name,
    cost: money(r.shareMinor),
    paid: money(r.paidMinor),
    balance: balanceNote(r, currency),
    color: r.finalBalanceMinor > 0 ? look.owed : r.finalBalanceMinor < 0 ? look.owe : look.muted,
    note: depositNote(r, currency),
  }));
  const total = money(input.totalMinor);
  // Without rows (the small pictures to pick from) there's nothing to add up: all bills were paid by someone.
  const paidTotal = rows.length ? money(input.rows.reduce((a, r) => a + r.paidMinor, 0)) : total;

  // Columns are as wide as their widest figure.
  const FIG = 15.5;
  const widest = (texts: string[], font: PicFont, size: number) => Math.ceil(Math.max(0, ...texts.map((s) => textWidth(s, font, size))));
  const costW = widest([...rows.map((r) => r.cost), total, 'Total cost'], f.bold, FIG);
  const paidW = widest([...rows.map((r) => r.paid), paidTotal, 'Paid'], f.semi, FIG);
  const balanceW = widest([...rows.map((r) => r.balance), 'Balance'], f.semi, FIG);
  const phoneNameW = PHONE - 2 * (MARGIN + PAD) - costW - paidW - 2 * GAP;
  const wide = rows.length > PHONE_ROWS || phoneNameW < 92;
  const nameW = wide ? Math.max(150, Math.min(210, widest(rows.map((r) => r.name), f.semi, 16))) : phoneNameW;
  const width = wide ? Math.max(560, 2 * (MARGIN + PAD) + nameW + costW + paidW + balanceW + 3 * GAP) : PHONE;
  const scale = width / PHONE;

  const left = MARGIN + PAD;
  const right = width - left;
  const xPaid = wide ? right - balanceW - GAP : right;
  const xCost = xPaid - paidW - GAP;
  const out: PicNode[] = [];
  const head = (scene.heading ?? heading(look))(input.groupName, total);
  const cardTop = (CARD_TOP + head.drop) * scale;
  let y = cardTop + 25;

  out.push(line(left, y, 'Member', f.semi, 12.5, look.muted), line(xCost, y, 'Total cost', f.semi, 12.5, look.muted, 'end'), line(xPaid, y, 'Paid', f.semi, 12.5, look.muted, 'end'));
  if (wide) out.push(line(right, y, 'Balance', f.semi, 12.5, look.muted, 'end'));
  y += 10;
  const rule = (thick = 1) => out.push(rect(left, y, right - left, thick, look.rule));
  rule(1.4);
  for (const r of rows) {
    y += 25;
    out.push(line(xCost, y, r.cost, f.bold, FIG, look.text, 'end'), line(xPaid, y, r.paid, f.body, FIG, look.muted, 'end'));
    if (wide) out.push(line(right, y, r.balance, f.semi, FIG, r.color, 'end'));
    wrap(r.name, f.semi, 16, nameW, 2).forEach((s, i) => {
      if (i) y += 19;
      out.push(line(left, y, s, f.semi, 16, look.text));
    });
    if (!wide) {
      y += 18;
      out.push(line(left, y, r.balance, f.semi, 13.5, r.color));
    }
    for (const s of r.note ? noteLines(r.note, f.body, 12.5, right - left) : []) {
      y += 16.5;
      out.push(line(left, y, s, f.body, 12.5, look.muted));
    }
    y += 11;
    rule();
  }
  y += 27;
  out.push(line(left, y, 'Total', f.bold, 16.5, look.text), line(xCost, y, total, f.bold, FIG, look.text, 'end'), line(xPaid, y, paidTotal, f.body, FIG, look.muted, 'end'));
  y += 8;
  for (const s of wrap('Total cost is each person’s share of the expenses, whoever paid. Paid is what they paid for expenses.', f.body, 11.5, right - left)) {
    y += 14.5;
    out.push(line(left, y, s, f.body, 11.5, look.muted));
  }
  const cardBottom = y + 15;
  const height = Math.round(cardBottom + FOOT * scale);

  const { defs, nodes: back } = backdrop(scene, height / scale, head.drop);
  return {
    width,
    height,
    photo: scene.photo,
    pixels: { width: Math.round(width * (wide ? 2.4 : 3)), height: Math.round(height * (wide ? 2.4 : 3)) },
    nodes: [
      defs,
      at(0, 0, [...back, ...head.nodes], scale),
      rect(MARGIN, cardTop + 3, width - 2 * MARGIN, cardBottom - cardTop, '#000000', { rx: 16, fillOpacity: 0.18 }),
      rect(MARGIN, cardTop, width - 2 * MARGIN, cardBottom - cardTop, look.card, { rx: 16 }),
      ...out,
      at(0, cardBottom, [el('text', { x: PHONE / 2, y: 21, fontFamily: f.semi, fontSize: 12, fill: look.footText, textAnchor: 'middle' }, 'Shared from Hisaab')], scale),
    ],
  };
}

/** Where the sky gives way to the land, behind the top of the card. */
const HORIZON = 212;

/** A scene, 360 wide and as tall as the picture needs. */
function backdrop(scene: Scene, height: number, drop: number): { defs: PicNode; nodes: PicNode[] } {
  return {
    defs: el('defs', {}, [fade(`sky-${scene.id}`, scene.sky), fade(`land-${scene.id}`, scene.land)]),
    nodes: [
      rect(0, 0, PHONE, HORIZON + 2 + drop, `url(#sky-${scene.id})`),
      at(0, drop, scene.top),
      rect(0, HORIZON + drop, PHONE, height - HORIZON - drop, `url(#land-${scene.id})`),
      at(0, height - FOOT, scene.foot),
    ],
  };
}

/** One line if it fits, otherwise a line for each part. */
const noteLines = (note: string, font: PicFont, size: number, max: number): string[] =>
  textWidth(note, font, size) <= max ? [note] : note.split(' · ').flatMap((part) => wrap(part, font, size, max));

const heading = (look: Scene['look']) => (name: string, total: string): Heading => {
  const { title, semi } = look.fonts;
  const x = 22;
  const max = PHONE - 2 * x;
  const fits = (s: number, lines: number) => wrap(name, title, s, max).length <= lines;
  const size = [34, 29, 25].find((s) => fits(s, 1)) ?? [25, 21].find((s) => fits(s, 2)) ?? 21;
  const lines = wrap(name, title, size, max, 2);
  const first = 38 + size * 0.86;
  const drop = (lines.length - 1) * (size + 3);
  return {
    drop,
    nodes: [
      el('text', { x, y: 31, fontFamily: semi, fontSize: 13.5, fill: look.title }, 'Cost per member'),
      ...lines.map((s, i) => el('text', { x, y: first + i * (size + 3), fontFamily: title, fontSize: size, fill: look.title }, s)),
      el('text', { x, y: first + drop + 24, fontFamily: semi, fontSize: 16.5, fill: look.title }, `Group total ${total}`),
    ],
  };
};
