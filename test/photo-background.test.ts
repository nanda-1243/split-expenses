/** Someone's own photo behind the cost per member: it can be seen, and the words read, whatever is on it. */
import { describe, expect, it } from 'vitest';
import { costPicture, type CostPicture } from '../src/features/group/picture/costPicture';
import type { PicNode } from '../src/features/group/picture/node';
import { photoScene } from '../src/features/group/picture/scenes/photo';
import { SCENES } from '../src/features/group/picture/scenes';
import { spendingRows } from '../src/features/group/spendingShare';
import { contrast, rgb } from './support/colour';
import { placedTexts } from './support/pictureSvg';

const PHOTO = 'file:///data/own.jpg';
const picture = (members: number, name = 'Coorg weekend') => {
  const people = Array.from({ length: members }, (_, i) => ({ personId: `${i}`, name: `Friend ${i}`, shareMinor: 100000, paidMinor: i ? 0 : 100000 * members, depositPaidMinor: 0, depositReceivedMinor: 0, finalBalanceMinor: i ? -100000 : 100000 * (members - 1) }));
  return costPicture({ groupName: name, rows: spendingRows(people, '0'), totalMinor: 100000 * members, currency: 'INR' }, photoScene(PHOTO));
};
const PICTURES: [string, CostPicture][] = [
  ['three members', picture(3)],
  ['40 members', picture(40)],
  ['a name in two lines', picture(6, 'Office offsite at Mahabaleshwar and Panchgani with everyone')],
];

/** Every rectangle and photo, at its place in the picture, from back to front. */
function layers(nodes: PicNode[], dx = 0, dy = 0, k = 1): { n: PicNode; x: number; y: number; w: number; h: number }[] {
  return nodes.flatMap((n) => {
    const a = n.attrs;
    if (n.tag === 'rect' || n.tag === 'image') return [{ n, x: dx + Number(a.x) * k, y: dy + Number(a.y) * k, w: Number(a.width) * k, h: Number(a.height) * k }];
    if (n.tag !== 'g') return [];
    const m = /^translate\((\S+) (\S+)\)(?: scale\((\S+)\))?$/.exec(String(a.transform))!;
    return layers(n.children as PicNode[], dx + Number(m[1]) * k, dy + Number(m[2]) * k, k * Number(m[3] ?? 1));
  });
}
const all = (nodes: PicNode[]): PicNode[] => nodes.flatMap((n) => [n, ...(Array.isArray(n.children) ? all(n.children) : [])]);

/** What is seen at a point under the words, for a photo that is all one colour. */
function seen(p: CostPicture, x: number, y: number, photo: number[]): number[] {
  const fades = new Map(all(p.nodes).filter((n) => n.tag === 'linearGradient').map((n) => [`url(#${n.attrs.id})`, (n.children as PicNode[]).map((s) => ({ at: Number(s.attrs.offset), c: rgb(String(s.attrs.stopColor)), o: Number(s.attrs.stopOpacity ?? 1) }))]));
  let c = [255, 0, 255];
  for (const l of layers(p.nodes)) {
    if (x < l.x || x > l.x + l.w || y < l.y || y > l.y + l.h) continue;
    const stops = fades.get(String(l.n.attrs.fill));
    let over = { c: photo, o: 1 };
    if (stops) {
      const at = (y - l.y) / l.h;
      const i = Math.max(1, stops.findIndex((s) => s.at >= at));
      const [a, b] = [stops[i - 1], stops[i]];
      const t = Math.min(1, Math.max(0, (at - a.at) / (b.at - a.at)));
      over = { c: a.c.map((v, j) => v + (b.c[j] - v) * t), o: a.o + (b.o - a.o) * t };
    } else if (l.n.tag === 'rect') over = { c: rgb(String(l.n.attrs.fill)), o: Number(l.n.attrs.fillOpacity ?? 1) };
    c = c.map((v, j) => v * (1 - over.o) + over.c[j] * over.o);
  }
  return c;
}

describe.each(PICTURES)('a photo behind %s', (_, p) => {
  const k = p.width / 360;
  const card = layers(p.nodes).find((l) => l.n.attrs.fill === '#FFFFFF' && l.w === p.width - 28)!;

  it('is seen from edge to edge above the table, and again below it', () => {
    const photos = layers(p.nodes).filter((l) => l.n.tag === 'image').sort((a, b) => a.y - b.y);
    expect(photos.map((l) => [l.n.attrs.href, l.x, l.w])).toEqual([[PHOTO, 0, p.width], [PHOTO, 0, p.width]]);
    // Cut to fit, never stretched.
    for (const l of photos) expect(l.n.attrs.preserveAspectRatio).toMatch(/^xMidY(Min|Mid|Max) slice$/);
    expect(photos[0].y).toBe(0);
    expect(photos[0].h).toBeGreaterThan(card.y);
    expect(photos[1].y).toBeLessThan(card.y + card.h);
    expect(photos[1].y + photos[1].h).toBeCloseTo(p.height, 0);
    // Nothing on it where people look first: at least 160 of the 360 across, almost as taken.
    for (const y of [2, 80, 160]) expect(seen(p, p.width / 2, y * k, [255, 255, 255])[1], `at ${y}`).toBeGreaterThan(255 * 0.8);
  });

  it('leaves the words on it readable, on a photo of snow, of the night and of anything between', () => {
    const words = placedTexts(p.nodes).filter((t) => !t.onCard);
    expect(words.map((t) => t.text)).toEqual(expect.arrayContaining(['Cost per member', 'Shared from Hisaab']));
    for (const t of words)
      for (const photo of [[255, 255, 255], [0, 0, 0], [128, 128, 128], [255, 240, 120]])
        for (const y of [t.y - t.size * 0.78, t.y + t.size * 0.24]) expect(contrast(t.fill, seen(p, t.x + (t.anchor === 'middle' ? 0 : 4), y, photo)), `“${t.text}” on ${photo}`).toBeGreaterThanOrEqual(4.5);
  });

  it('never shows through the table', () => {
    for (const t of placedTexts(p.nodes).filter((x) => x.onCard)) expect(seen(p, t.anchor === 'end' ? t.x - 3 : t.x + 3, t.y, [255, 0, 0]), t.text).toEqual([255, 255, 255]);
  });
});

it('has a name of its own that no drawn background has', () => {
  expect(photoScene(PHOTO)).toMatchObject({ id: 'photo', name: 'Your photo', photo: PHOTO });
  expect(SCENES.map((s) => s.id)).not.toContain('photo');
  expect(picture(3).photo).toBe(PHOTO);
});
