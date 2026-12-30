/** Sharing the cost per member: pick a scene, send the picture, and the words whenever the picture can't go. */
import { act, createElement, Fragment, type ReactNode } from 'react';
// @ts-expect-error react-dom is here for react-native-web; its types aren't installed
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveExpense } from '../src/db/repo/expenses';
import { createGroup, listGroupMembers, getOrCreateDirectGroup } from '../src/db/repo/groups';
import { getSceneChoice } from '../src/db/repo/sceneChoice';
import type { AppDB } from '../src/db/types';
import type { CostPicture } from '../src/features/group/picture/costPicture';
import { setSelfName } from '../src/features/profile/selfName';
import { makeDb } from './helpers';
import { installMiniDom } from './support/miniDom';
import { placedTexts } from './support/pictureSvg';

type Props = Record<string, any>;
const at = {
  db: null as unknown as AppDB, me: '', params: {} as Props, os: 'android', by: new Map<string, Props>(), text: [] as string[],
  /** The big picture on screen, and what the phone makes of it. */
  shown: null as CostPicture | null, png: 'aVBORw==' as string | null | Error, asked: [] as Props[], log: [] as string[], files: true as boolean,
};
const words = (c: ReactNode): string => (Array.isArray(c) ? c.map(words).join('') : typeof c === 'string' || typeof c === 'number' ? String(c) : '');
const box = (p: Props) => createElement(Fragment, null, p.children as ReactNode, p.footer as ReactNode);

vi.mock('expo-router', () => ({ useLocalSearchParams: () => at.params }));
vi.mock('react-native', async () => {
  const { useEffect } = await import('react');
  return {
    Platform: { get OS() { return at.os; } },
    PixelRatio: { get: () => 3 },
    Share: { share: (o: { message: string }) => at.log.push(`text: ${o.message.split('\n')[0]}`) },
    View: (p: Props) => {
      useEffect(() => p.onLayout?.({ nativeEvent: { layout: { width: 361 } } }), []); // eslint-disable-line react-hooks/exhaustive-deps
      if (p.accessibilityLabel) at.by.set(p.accessibilityRole, p);
      return box(p);
    },
    Pressable: (p: Props) => (at.by.set(p.accessibilityLabel, p), box(p)),
    FlatList: (p: Props) => createElement(Fragment, null, p.data.map((item: Props) => createElement(Fragment, { key: item.id }, p.renderItem({ item })))),
  };
});
vi.mock('react-native-svg', async () => {
  const { useImperativeHandle } = await import('react');
  const Svg = (p: Props) => {
    useImperativeHandle(p.ref, () => ({
      toDataURL: (done: (png: string) => void, size: Props) => {
        at.asked.push(size);
        if (at.png instanceof Error) throw at.png;
        if (at.png !== null) done(at.png);
      },
    }));
    return null;
  };
  return { default: Svg, ...Object.fromEntries(['Circle', 'Defs', 'Ellipse', 'G', 'LinearGradient', 'Path', 'Rect', 'Stop', 'Text'].map((n) => [n, () => null])) };
});
vi.mock('expo-file-system', () => ({
  Paths: { cache: 'cache' },
  File: class {
    uri: string;
    constructor(dir: string, name: string) { this.uri = `file:///${dir}/${name}`; }
    create(o: Props) { at.log.push(`create ${JSON.stringify(o)}`); }
    async write(s: string, o: Props) { await null; at.log.push(`saved ${s} as ${o.encoding}`); }
  },
}));
vi.mock('expo-sharing', () => ({
  shareAsync: async (uri: string, o: Props) => {
    if (!at.files) throw new Error('Another share request is being processed now.');
    at.log.push(`${o.mimeType}: ${uri} “${o.dialogTitle}”`);
  },
}));
vi.mock('../src/db/client', () => ({ getDb: () => ({ db: at.db, me: at.me }) }));
vi.mock('../src/lib/nav', () => ({ goBack: () => {} }));
vi.mock('../src/lib/haptics', () => ({ hapticSelection: () => {} }));
vi.mock('../src/ui/theme', () => ({ space: {}, useTheme: () => ({ radius: {} }) }));
vi.mock('../src/ui/components', () => ({
  Screen: box,
  Button: (p: Props) => (at.by.set(p.title, p), null),
  Empty: (p: Props) => (at.text.push(p.title), null),
  T: (p: Props) => (at.text.push(words(p.children)), null),
}));
const drawing = await vi.importActual<typeof import('../src/features/group/picture/PictureSvg')>('../src/features/group/picture/PictureSvg');
vi.mock('../src/features/group/picture/PictureSvg', async (original) => {
  const real = await original<typeof import('../src/features/group/picture/PictureSvg')>();
  return { ...real, PictureSvg: (p: Props) => ((p.svgRef ? (at.shown = p.picture) : 0), createElement(real.PictureSvg, p as never)) };
});

const { default: ShareCost } = await import('../src/app/group/share-cost');

let root: { render(e: unknown): void; unmount(): void } | null = null;
const open = (id: string, params: Props = {}) => {
  act(() => root?.unmount());
  Object.assign(at, { params: { id, ...params }, by: new Map(), text: [], shown: null, asked: [], log: [] });
  root = createRoot(installMiniDom());
  act(() => root!.render(createElement(ShareCost)));
};
const press = (label: string) => act(async () => void (await at.by.get(label)!.onPress()));
const scene = () => ['Hills at sunrise', 'Train over the hills', 'Night camp', 'Home street', 'Dinner table'].filter((n) => at.by.get(n)?.accessibilityState.checked);

let trip: string;
const group = (type: 'trip' | 'home', members: string[], name = 'Coorg weekend') => {
  const id = createGroup(at.db, { name, type, newMembers: members.map((displayName) => ({ displayName })) });
  bill(id);
  return id;
};
const bill = (id: string) => {
  const who = listGroupMembers(at.db, id).map((m) => m.id);
  const r = saveExpense(at.db, { groupId: id, description: 'Jeep', categoryId: 'cat_food', currency: 'INR', amountMinor: 300000, spentOn: '2026-12-30', payers: [{ personId: at.me, amountMinor: 300000 }], splitType: 'equal', splitInputs: who.map((personId) => ({ personId })) });
  if (!r.ok) throw new Error(JSON.stringify(r.error));
};

beforeEach(() => {
  const { db, me } = makeDb() as { db: AppDB; me: string };
  Object.assign(at, { db, me, os: 'android', png: 'aVBORw==', files: true });
  setSelfName(db, 'Nila');
  trip = group('trip', ['Asha Rao', 'Bo']);
});
afterEach(() => {
  vi.useRealTimers();
  act(() => root?.unmount());
  root = null;
});

describe('sharing the cost per member', () => {
  it('shows the picture you’ll send, with your own name on it', () => {
    open(trip);
    const said = placedTexts(at.shown!.nodes).map((t) => t.text);
    expect(said).toEqual(expect.arrayContaining(['Coorg weekend', 'Group total ₹3,000.00', 'Nila', 'Asha Rao', 'gets back ₹2,000.00', 'owes ₹1,000.00']));
    expect(said).not.toContain('You');
    expect(scene()).toEqual(['Hills at sunrise']);
  });

  it('sends the picture at its full size, once the file is saved', async () => {
    open(trip);
    await press('Send picture');
    expect(at.asked).toEqual([at.shown!.pixels]);
    expect(at.log).toEqual(['create {"overwrite":true}', 'saved aVBORw== as base64', 'image/png: file:///cache/hisaab-cost-per-member.png “Coorg weekend: cost per member”']);
    expect(at.by.get('Send picture')!.loading).toBe(false);
  });

  it('changes the background before sending, and opens on the last one next time', async () => {
    open(trip);
    await press('Night camp');
    await press('Train over the hills');
    expect(scene()).toEqual(['Train over the hills']);
    expect(at.shown!.nodes[0].children).toEqual([expect.objectContaining({ attrs: expect.objectContaining({ id: 'sky-train' }) }), expect.anything()]);
    open(group('trip', ['Cy'], 'Next trip'));
    expect(scene()).toEqual(['Train over the hills']);
    // A home starts with its own, and keeps its own choice.
    open(group('home', ['Cy'], 'Flat'));
    expect(scene()).toEqual(['Home street']);
    expect([getSceneChoice(at.db, 'trip'), getSceneChoice(at.db, 'home')]).toEqual(['train', null]);
  });

  it('sends the words when asked', async () => {
    open(trip);
    await press('Send as text');
    expect(at.log).toEqual(['text: Coorg weekend: cost per member']);
  });

  it.each([
    ['the phone can’t draw it', () => (at.png = new Error('no view'))],
    ['the picture comes out empty', () => (at.png = '')],
    ['the share sheet refuses the file', () => (at.files = false)],
  ])('sends the words, and says so, when %s', async (_, breakIt) => {
    breakIt();
    open(trip);
    await press('Send picture');
    expect(at.log.at(-1)).toBe('text: Coorg weekend: cost per member');
    expect(at.text).toContain('The picture didn’t work on this phone, so here is the text.');
    expect(at.by.get('Send picture')!.loading).toBe(false);
  });

  it('gives up on a picture that never comes', async () => {
    vi.useFakeTimers();
    at.png = null;
    open(trip);
    const sending = press('Send picture');
    await act(async () => void (await vi.advanceTimersByTimeAsync(7900)));
    expect(at.log).toEqual([]);
    await act(async () => void (await vi.advanceTimersByTimeAsync(200)));
    await sending;
    expect(at.log).toEqual(['text: Coorg weekend: cost per member']);
  });

  it('names a 1:1 after both people', () => {
    const asha = listGroupMembers(at.db, trip).find((m) => m.id !== at.me)!.id;
    const id = getOrCreateDirectGroup(at.db, asha);
    bill(id);
    open(id);
    expect(placedTexts(at.shown!.nodes).map((t) => t.text)).toContain('Asha Rao & Nila');
  });

  it('offers only the words for a very big group, and in a browser', () => {
    open(group('trip', Array.from({ length: 40 }, (_, i) => `Friend ${i}`), 'Reunion'));
    expect([at.shown, at.by.has('Send picture'), at.by.get('Send as text')!.variant]).toEqual([null, false, 'primary']);
    at.os = 'web';
    open(trip);
    expect([!!at.shown, at.by.has('Send picture')]).toEqual([true, false]);
  });

  it('asks iOS for the same size in points', async () => {
    at.os = 'ios';
    open(trip);
    await press('Send picture');
    expect(at.asked).toEqual([{ width: 360, height: Math.round(at.shown!.pixels.height / 3) }]);
  });

  it('says so when the group is gone', () => {
    open('nope');
    expect(at.text).toEqual(['Group not found']);
  });
});

it('draws every part of the picture with react-native-svg', () => {
  open(trip);
  const flat = (e: any): any[] => (Array.isArray(e) ? e.flatMap(flat) : e?.props ? [e, ...flat(e.props.children)] : []);
  const svg: any = drawing.PictureSvg({ picture: at.shown!, width: 361 });
  expect(svg.props).toMatchObject({ width: 361, viewBox: `0 0 360 ${at.shown!.height}` });
  const parts = flat(svg.props.children);
  expect(parts.length).toBeGreaterThan(100);
  for (const p of parts) expect(p.type).toBeTypeOf('function');
});
