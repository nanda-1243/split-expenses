/** The cost per member as a picture: it says what the text says, and everything fits and can be read. */
import { describe, expect, it } from 'vitest';
import { formatMoney } from '../src/domain/money';
import { costPicture, type CostPicture } from '../src/features/group/picture/costPicture';
import type { PicNode } from '../src/features/group/picture/node';
import { SCENES, sceneFor } from '../src/features/group/picture/scenes';
import type { Scene } from '../src/features/group/picture/scenes/scene';
import { textWidth, wrap, type PicFont } from '../src/features/group/picture/text';
import { balanceNote, depositNote, spendingRows, type MemberSpendingInput } from '../src/features/group/spendingShare';
import { placedTexts, type PlacedText } from './support/pictureSvg';

const person = (name: string, shareMinor: number, paidMinor: number, depositPaidMinor = 0, depositReceivedMinor = 0): MemberSpendingInput => ({
  personId: name, name, shareMinor, paidMinor, depositPaidMinor, depositReceivedMinor, finalBalanceMinor: paidMinor - shareMinor + depositPaidMinor - depositReceivedMinor,
});
const TRIP = [person('Asha Rao', 1864250, 4210000, 0, 2000000), person('Bo', 1791500, 1325500), person('Meera Nair', 1642075, 186000, 1000000), person('Kabir', 1518325, 2174000), person('Devika Subramanian', 1427600, 0, 1000000), person('Rohan', 1106250, 1454500)];
const LONG = 'Venkata Satyanarayana Murthy Kompella Subrahmanyam';
const draw = (members: MemberSpendingInput[], o: { name?: string; scene?: Scene; currency?: string } = {}) =>
  costPicture({ groupName: o.name ?? 'Coorg weekend', rows: spendingRows(members, 'Bo'), totalMinor: members.reduce((a, m) => a + m.shareMinor, 0), currency: o.currency ?? 'INR' }, o.scene ?? sceneFor(null, 'trip'));

const cases = (scene: Scene): [string, CostPicture][] => [
  ['a trip of six', draw(TRIP, { scene })],
  ['one member', draw([person('Bo', 0, 0)], { scene })],
  ['long names', draw([...TRIP, person(LONG, 900000, 0), person('Wolfeschlegelsteinhausenbergerdorff', 800000, 0, 100)], { scene, name: 'Office offsite at Mahabaleshwar and Panchgani with everyone, December 2026' })],
  ['40 members', draw(Array.from({ length: 40 }, (_, i) => person(i % 5 ? `Member ${i}` : `${LONG} ${i}`, 1000000 + i, i % 3 ? 0 : 3000000, i % 4 ? 0 : 500000, i % 7 ? 0 : 250000)), { scene })],
  ['crores', draw([person('Asha', 1234567899, 98765432100, 0, 50000000), person(LONG, 99999999999, 0, 50000000)], { scene })],
  ['a small picture to pick from, crores', costPicture({ groupName: 'Goa with the family', rows: [], totalMinor: 123456789012, currency: 'INR' }, scene)],
  ['a currency without a sign of its own', draw(TRIP, { scene, currency: 'KWD' })],
  ['other scripts and emoji', draw([person('అనన్య శర్మ', 500000, 0, 100000), person('प्रियंका चतुर्वेदी 🏔️', 500000, 1000000, 0, 100000)], { scene, name: '🎉 Meera & Kabir’s <wedding>' })],
];
const CASES = SCENES.flatMap((s) => cases(s).map(([name, p]): [string, string, CostPicture, Scene] => [s.id, name, p, s]));

const box = (t: PlacedText) => {
  const w = textWidth(t.text, t.font as PicFont, t.size);
  const left = t.anchor === 'end' ? t.x - w : t.anchor === 'middle' ? t.x - w / 2 : t.x;
  return { left, right: left + w, top: t.y - t.size * 0.78, bottom: t.y + t.size * 0.24 };
};
const all = (nodes: PicNode[]): PicNode[] => nodes.flatMap((n) => [n, ...(Array.isArray(n.children) ? all(n.children) : [])]);

describe('the cost per member as a picture', () => {
  it('has every name, figure, balance and deposit note, with your own name instead of “You”', () => {
    const texts = placedTexts(draw(TRIP).nodes).map((t) => t.text);
    const said = texts.join(' ');
    expect(said).toContain('Coorg weekend Group total ₹93,500.00');
    for (const r of spendingRows(TRIP, 'Bo')) {
      expect(said).toContain(r.name);
      expect(texts).toContain(formatMoney(r.shareMinor, 'INR'));
      expect(texts).toContain(formatMoney(r.paidMinor, 'INR'));
      expect(texts).toContain(balanceNote(r, 'INR'));
      for (const part of depositNote(r, 'INR')?.split(' · ') ?? []) expect(said).toContain(part);
    }
    expect(texts).toContain('gets back ₹3,457.50');
    expect(texts).toContain('owes ₹4,660.00');
    expect(texts).not.toContain('You');
    expect(texts).toContain('Shared from Hisaab');
  });

  it('says who gets back and who owes beside each name in a big group too', () => {
    const texts = placedTexts(cases(SCENES[0])[3][1].nodes).map((t) => t.text);
    expect(texts).toContain('Balance');
    expect(texts.filter((s) => /^(gets back|owes) /.test(s) || s === 'settled')).toHaveLength(40);
  });

  it.each(CASES)('%s, %s: nothing runs over an edge or over something else', (_, _name, p) => {
    const boxes = placedTexts(p.nodes).map((t) => ({ t, ...box(t) }));
    for (const b of boxes) {
      const edge = b.t.onCard ? 30 : 14;
      expect(b.left, b.t.text).toBeGreaterThanOrEqual(edge - 0.01);
      expect(b.right, b.t.text).toBeLessThanOrEqual(p.width - edge + 0.01);
      expect(b.bottom, b.t.text).toBeLessThan(p.height);
    }
    boxes.forEach((a, i) =>
      boxes.slice(i + 1).forEach((b) => {
        const apart = a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
        expect(apart, `“${a.t.text}” and “${b.t.text}”`).toBe(true);
      }),
    );
  });

  it.each(CASES)('%s, %s: an image a phone can make and a chat can show', (_, _name, { width, height, pixels }) => {
    expect(pixels.width).toBeGreaterThanOrEqual(1080);
    expect(pixels.width * pixels.height * 4).toBeLessThan(64 * 1024 * 1024);
    expect(pixels.width / pixels.height).toBeCloseTo(width / height, 2);
  });

});

describe.each(SCENES.map((s) => [s.id, s] as const))('the scene “%s”', (_, scene) => {
  it('leaves the words on it readable', () => {
    for (const name of ['Coorg weekend', 'Office offsite at Mahabaleshwar and Panchgani']) {
      const { nodes, height } = draw(TRIP, { scene, name });
      const skyHeight = Number(all(nodes).find((n) => n.attrs.fill === `url(#sky-${scene.id})`)!.attrs.height);
      for (const t of placedTexts(nodes).filter((x) => !x.onCard && x.text !== 'Shared from Hisaab')) {
        const large = t.size >= 24 || (t.size >= 18.5 && t.font.endsWith('Bold'));
        const behind = scene.look.titleOn ? [rgb(scene.look.titleOn)] : [t.y - t.size * 0.7, t.y].map((y) => colourAt(scene.sky, y / skyHeight));
        for (const c of behind) expect(contrast(t.fill, c), t.text).toBeGreaterThanOrEqual(large ? 3 : 4.5);
      }
      const last = placedTexts(nodes).find((t) => t.text === 'Shared from Hisaab')!;
      expect(contrast(last.fill, colourAt(scene.land, (last.y - skyHeight) / (height - skyHeight))), last.text).toBeGreaterThanOrEqual(4.5);
    }
    for (const k of ['text', 'muted', 'owed', 'owe'] as const) expect(contrast(scene.look[k], scene.look.card), k).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps clear of the name and the total, however long they are', () => {
    if (scene.heading) return; // it brings a sign of its own to stand on
    for (const { n, x, y } of marks(scene.top)) {
      const onName = x > 22 && x < 338 && y > 28 && y < 77;
      const onTotal = x > 22 && x < 270 && y >= 77 && y < 95;
      if (!onName && !onTotal) continue;
      const sky = colourAt(scene.sky, y / 214);
      const alpha = Number(n.attrs.fillOpacity ?? 1);
      const seen = rgb(String(n.attrs.fill)).map((v, i) => v * alpha + sky[i] * (1 - alpha));
      expect(contrast(scene.look.title, seen), `${n.tag} ${n.attrs.d ?? ''} in ${n.attrs.fill} at ${x}, ${y}`).toBeGreaterThanOrEqual(onName ? 3 : 4.5);
    }
  });

  it('is drawn with plain shapes in full colours, and has a name', () => {
    for (const n of all([...scene.top, ...scene.foot])) {
      expect(['g', 'path', 'rect', 'circle', 'ellipse']).toContain(n.tag);
      for (const k of ['fill', 'stroke'] as const) if (n.attrs[k] !== undefined) expect(String(n.attrs[k]), n.tag).toMatch(/^(none|#[0-9A-F]{6})$/);
      for (const v of Object.values(n.attrs)) expect(String(v)).not.toMatch(/NaN|undefined|Infinity/);
    }
    for (const stops of [scene.sky, scene.land]) {
      expect([stops[0][0], stops[stops.length - 1][0]]).toEqual([0, 1]);
      for (const [, c] of stops) expect(c).toMatch(/^#[0-9A-F]{6}$/);
    }
    expect(scene.id).toMatch(/^[a-z][a-z-]*$/);
    expect(scene.name).toMatch(/^[A-Z].{2,24}$/);
  });
});

it('every scene has an id of its own; a kind of group starts with one that suits it', () => {
  expect(new Set(SCENES.map((s) => s.id)).size).toBe(SCENES.length);
  expect(SCENES.slice(0, 3).map((s) => s.id)).toEqual(['hills', 'train', 'camp']);
  expect(sceneFor(null, 'trip').id).toBe('hills');
  expect(sceneFor(null, 'home').id).toBe('street');
  expect(sceneFor('train', 'home').id).toBe('train');
  expect(sceneFor('gone in this version', 'other').id).toBe('feast');
});

describe('text on the picture', () => {
  const font: PicFont = 'FamiljenGrotesk-Regular';
  it('knows the letters of the font: every figure is as wide as the next', () => {
    expect(new Set([...'0123456789'].map((c) => textWidth(c, font, 10))).size).toBe(1);
    expect(textWidth('₹1,234.00', font, 10)).toBeCloseTo(5.72 + 7 * 5.67 - 5.67 + 2.1 + 2.1, 1);
  });
  it('breaks between words, cuts words that are too long, and ends a cut text in …', () => {
    expect(wrap('Asha Rao', font, 16, 200)).toEqual(['Asha Rao']);
    expect(wrap('Devika Subramanian', font, 16, 110)).toEqual(['Devika', 'Subramanian']);
    expect(wrap('Wolfeschlegelsteinhausen', font, 16, 100).join('')).toBe('Wolfeschlegelsteinhausen');
    const cut = wrap(LONG, font, 16, 110, 2);
    expect(cut).toHaveLength(2);
    expect(cut[1]).toMatch(/…$/);
    for (const s of cut) expect(textWidth(s, font, 16)).toBeLessThanOrEqual(110);
    expect(wrap('', font, 16, 100)).toEqual(['']);
  });
  it('never parts a letter from its marks', () => {
    for (const s of wrap('ప్రియాంకాచతుర్వేది', font, 16, 40)) expect(s).not.toMatch(/^\p{M}/u);
  });
});

/** Where the filled shapes of a drawing reach: round the edge of circles, the corners of the rest. Lines and stars are too thin to matter. */
function marks(nodes: PicNode[], dx = 0, dy = 0, k = 1): { n: PicNode; x: number; y: number }[] {
  return nodes.flatMap((n) => {
    const a = n.attrs;
    if (n.tag === 'g') {
      const m = /^translate\((\S+) (\S+)\)(?: scale\((\S+)\))?$/.exec(String(a.transform))!;
      return marks(n.children as PicNode[], dx + Number(m[1]) * k, dy + Number(m[2]) * k, k * Number(m[3] ?? 1));
    }
    const [cx, cy, rx, ry] = [a.cx, a.cy, a.r ?? a.rx, a.r ?? a.ry].map(Number);
    if (a.fill === 'none' || rx * k <= 1.5) return [];
    const points =
      n.tag === 'path' ? corners(String(a.d))
      : n.tag === 'rect' ? [0, 0.25, 0.5, 0.75, 1].flatMap((i) => [0, 0.5, 1].map((j) => [Number(a.x) + i * Number(a.width), Number(a.y) + j * Number(a.height)]))
      : [[cx, cy], ...Array.from({ length: 12 }, (_, i) => [cx + rx * 0.98 * Math.cos((i * Math.PI) / 6), cy + ry * 0.98 * Math.sin((i * Math.PI) / 6)])];
    return points.map(([x, y]) => ({ n, x: dx + x * k, y: dy + y * k }));
  });
}
/** The points a path goes through (its curves' ends, not their bulges). */
function corners(d: string): number[][] {
  const size: Record<string, number> = { M: 2, L: 2, T: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, A: 7 };
  const out: number[][] = [];
  let [x, y] = [0, 0];
  for (const [, cmd, rest] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    const nums = (rest.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    const n = size[cmd.toUpperCase()];
    const [ox, oy] = cmd === cmd.toLowerCase() ? [1, 1] : [0, 0];
    for (let i = 0; n && i + n <= nums.length; i += n) {
      const end = nums.slice(i, i + n);
      if (cmd.toUpperCase() !== 'V') x = ox * x + end[n === 1 ? 0 : n - 2];
      if (cmd.toUpperCase() !== 'H') y = oy * y + end[n - 1];
      out.push([x, y]);
    }
  }
  return out;
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luminance = (c: number[]) => c.map((v) => v / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((a, x, i) => a + x * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a: string | number[], b: string | number[]) => {
  const [hi, lo] = [a, b].map((c) => luminance(typeof c === 'string' ? rgb(c) : c)).sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
function colourAt(gradient: Scene['sky'], at: number): number[] {
  const stops = gradient.map(([o, c]) => ({ o, c: rgb(c) }));
  const i = Math.max(1, stops.findIndex((s) => s.o >= at));
  const [a, b] = [stops[i - 1], stops[i]];
  const k = Math.min(1, Math.max(0, (at - a.o) / (b.o - a.o)));
  return a.c.map((v, j) => v + (b.c[j] - v) * k);
}
