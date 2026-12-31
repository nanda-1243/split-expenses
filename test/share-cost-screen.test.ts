/** Sharing the cost per member: pick a scene, send the picture, and the words whenever the picture can't go. */
import { act, createElement, Fragment, type ReactNode } from 'react';
// @ts-expect-error react-dom is here for react-native-web; its types aren't installed
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveExpense } from '../src/db/repo/expenses';
import { createGroup, listGroupMembers, getOrCreateDirectGroup } from '../src/db/repo/groups';
import { getSceneChoice, setSceneChoice } from '../src/db/repo/sceneChoice';
import type { AppDB } from '../src/db/types';
import type { CostPicture } from '../src/features/group/picture/costPicture';
import { SCENES } from '../src/features/group/picture/scenes';
import type { Scene } from '../src/features/group/picture/scenes/scene';
import { setSelfName } from '../src/features/profile/selfName';
import { makeDb } from './helpers';
import { installMiniDom } from './support/miniDom';
import { placedTexts } from './support/pictureSvg';

type Props = Record<string, any>;
const at = {
  db: null as unknown as AppDB, me: '', params: {} as Props, os: 'android', by: new Map<string, Props>(), text: [] as string[],
  /** The big picture on screen, and what the phone makes of it. */
  shown: null as CostPicture | null, png: 'aVBORw==' as string | null | Error, asked: [] as Props[], log: [] as string[], files: true as boolean,
  /** The person's own photo on this phone, the one they pick next, and the photo loading behind the drawing. */
  own: null as string | null, next: null as string | null | Error, loading: null as Props | null,
  /** The boxes of the small pictures. */
  boxes: [] as Props[],
};
const words = (c: ReactNode): string => (Array.isArray(c) ? c.map(words).join('') : typeof c === 'string' || typeof c === 'number' ? String(c) : '');
const box = (p: Props) => createElement(Fragment, null, p.children as ReactNode, p.footer as ReactNode);

vi.mock('expo-router', () => ({ useLocalSearchParams: () => at.params }));
vi.mock('react-native', async () => {
  const { useEffect } = await import('react');
  return {
    Platform: { get OS() { return at.os; } },
    Linking: { openURL: async (url: string) => at.log.push(`web: ${url}`) },
    PixelRatio: { get: () => 3 },
    Share: { share: (o: { message: string }) => at.log.push(`text: ${o.message.split('\n')[0]}`) },
    View: (p: Props) => {
      useEffect(() => p.onLayout?.({ nativeEvent: { layout: { width: 361 } } }), []); // eslint-disable-line react-hooks/exhaustive-deps
      if (p.accessibilityLabel) at.by.set(p.accessibilityRole, p);
      if (p.accessibilityElementsHidden) at.boxes.push(p);
      return box(p);
    },
    Pressable: (p: Props) => (at.by.set(p.accessibilityLabel, p), box(p)),
    Image: (p: Props) => (p.onLoad ? (at.loading = p) : 0, null),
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
  return { default: Svg, ...Object.fromEntries(['Circle', 'Defs', 'Ellipse', 'G', 'Image', 'LinearGradient', 'Path', 'Rect', 'Stop', 'Text'].map((n) => [n, () => null])) };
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
vi.mock('../src/features/group/picture/ownPhoto', () => ({
  ownPhoto: () => at.own,
  takeOwnPhoto: async (_: AppDB, source: string) => {
    at.log.push(`photo from the ${source}`);
    if (at.next instanceof Error) throw at.next;
    return at.next && (at.own = at.next);
  },
  removeOwnPhoto: () => (at.own = null),
}));
vi.mock('../src/ui/confirm', () => ({ notify: (title: string) => at.log.push(`notice: ${title}`) }));
vi.mock('../src/db/client', () => ({ getDb: () => ({ db: at.db, me: at.me }) }));
vi.mock('../src/lib/nav', () => ({ goBack: () => {} }));
vi.mock('../src/lib/haptics', () => ({ hapticSelection: () => {} }));
vi.mock('../src/ui/theme', () => ({ space: {}, useTheme: () => ({ radius: {} }) }));
vi.mock('../src/ui/components', () => ({
  Screen: box,
  Labelled: () => null,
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
  Object.assign(at, { params: { id, ...params }, by: new Map(), text: [], shown: null, asked: [], log: [], loading: null, boxes: [] });
  root = createRoot(installMiniDom());
  act(() => root!.render(createElement(ShareCost)));
};
const press = (label: string) => act(async () => void (await at.by.get(label)!.onPress()));
const scene = () => ['Hills at sunrise', 'Train over the hills', 'Night camp', 'Home street', 'Dinner table', 'Tower by the lake', 'Coffee cup', 'Stones', 'Galaxies'].filter((n) => at.by.get(n)?.accessibilityState.checked);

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
  Object.assign(at, { db, me, os: 'android', png: 'aVBORw==', files: true, own: null, next: null });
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

describe('your own photo behind it', () => {
  const PHOTO = 'file:///documents/picture-photo/1.jpg';
  const [TAKE, CHOOSE] = ['📷 Take photo', '🖼️ Choose photo'];
  /** Presses, and keeps only what is on screen afterwards. */
  const pressFresh = (label: string) => { const p = at.by.get(label)!; at.by = new Map(); return act(async () => void (await p.onPress())); };

  it('is taken or chosen from the row of backgrounds, and goes in the picture', async () => {
    open(trip);
    expect(at.by.has(CHOOSE)).toBe(false);
    await press('Your photo');
    expect([at.by.has(TAKE), at.by.has(CHOOSE), at.by.has('Remove photo')]).toEqual([true, true, false]);
    expect([at.shown!.photo, scene()]).toEqual([undefined, ['Hills at sunrise']]);
    at.next = PHOTO;
    await press(CHOOSE);
    expect(at.log).toEqual(['photo from the library']);
    expect([at.shown!.photo, at.by.get('Your photo')!.accessibilityState.checked, scene()]).toEqual([PHOTO, true, []]);
    expect(at.text).toContain('The photo stays on this phone. Only the finished picture is shared.');
  });

  it('is waited for: the picture never goes without it', async () => {
    at.own = PHOTO;
    open(trip);
    await press('Your photo');
    expect(at.by.get('Send picture')!.loading).toBe(true);
    // Loaded whole: a phone that shrinks it to fit the screen keeps no copy the drawing can use.
    expect(at.loading).toMatchObject({ source: { uri: PHOTO }, resizeMethod: 'scale' });
    act(() => at.loading!.onLoad());
    expect(at.by.get('Send picture')!.loading).toBe(false);
    await press('Send picture');
    expect(at.asked).toEqual([at.shown!.pixels]);
    // Another photo is waited for again.
    at.next = `${PHOTO}2`;
    await press(TAKE);
    expect([at.shown!.photo, at.by.get('Send picture')!.loading]).toEqual([`${PHOTO}2`, true]);
  });

  it('is still there next time, for every kind of group', async () => {
    at.own = PHOTO;
    open(trip);
    await press('Your photo');
    open(group('trip', ['Cy'], 'Next trip'));
    expect(at.shown!.photo).toBe(PHOTO);
    open(group('home', ['Cy'], 'Flat'));
    expect(scene()).toEqual(['Home street']);
    await press('Your photo');
    expect(at.shown!.photo).toBe(PHOTO);
  });

  it('gives way to a drawn background, and comes back', async () => {
    at.own = PHOTO;
    open(trip);
    await press('Your photo');
    await pressFresh('Night camp');
    expect([at.shown!.photo, scene(), at.by.has(CHOOSE), at.by.get('Send picture')!.loading]).toEqual([undefined, ['Night camp'], false, false]);
    await press('Your photo');
    expect(at.shown!.photo).toBe(PHOTO);
  });

  it('can be removed: then the group’s first background is back', async () => {
    at.own = PHOTO;
    setSceneChoice(at.db, 'trip', 'photo');
    open(trip);
    await press('Remove photo');
    expect([at.own, at.shown!.photo, scene()]).toEqual([null, undefined, ['Hills at sunrise']]);
    open(trip);
    expect([at.shown!.photo, scene()]).toEqual([undefined, ['Hills at sunrise']]);
  });

  it('changes nothing when nobody picks one, or it can’t be used', async () => {
    open(trip);
    await press('Your photo');
    await press(TAKE);
    at.next = new Error('Could not decode the image');
    await press(TAKE);
    expect(at.log).toEqual(['photo from the camera', 'photo from the camera', 'notice: Couldn’t use that photo']);
    expect([at.shown!.photo, scene(), at.by.get(TAKE)!.loading]).toEqual([undefined, ['Hills at sunrise'], false]);
  });

  it('gives way to a drawn background when this phone can’t open it any more', () => {
    at.own = PHOTO;
    setSceneChoice(at.db, 'trip', 'photo');
    open(trip);
    act(() => at.loading!.onError());
    expect([at.shown!.photo, scene(), at.by.get('Send picture')!.loading]).toEqual([undefined, ['Hills at sunrise'], false]);
    expect(at.text).toContain('Your photo can’t be opened on this phone. Take or choose it again.');
    expect(at.by.has(CHOOSE)).toBe(true);
  });

  it('isn’t offered in a browser', () => {
    at.os = 'web';
    open(trip);
    expect(at.by.has('Your photo')).toBe(false);
  });
});

describe('a photo that comes with the app', () => {
  const credit = () => ['Photo by Daniel Büchele', 'CC BY 2.0'].map((l) => at.by.has(l));

  it('is sent once it is loaded, and is still picked next time', async () => {
    open(trip);
    await press('Tower by the lake');
    expect([scene(), at.shown!.photo, at.by.get('Send picture')!.loading]).toEqual([['Tower by the lake'], 'bundled:tower', true]);
    expect(at.by.get('image')!.accessibilityLabel).toContain('on Tower by the lake.');
    act(() => at.loading!.onLoad());
    expect(at.by.get('Send picture')!.loading).toBe(false);
    await press('Send picture');
    expect(at.log.at(-1)).toMatch(/^image\/png: /);
    // Another one is waited for again; a drawn one isn't.
    await press('Stones');
    expect(at.by.get('Send picture')!.loading).toBe(true);
    await press('Night camp');
    expect(at.by.get('Send picture')!.loading).toBe(false);
    await press('Galaxies');
    open(trip);
    expect(scene()).toEqual(['Galaxies']);
  });

  it('names who took it, with links, and not the buttons for your own photo', async () => {
    open(trip);
    expect(credit()).toEqual([false, false]);
    await press('Tower by the lake');
    expect(credit()).toEqual([true, true]);
    expect([at.by.has('📷 Take photo'), at.by.has('Remove photo')]).toEqual([false, false]);
    await press('Photo by Daniel Büchele');
    await press('CC BY 2.0');
    expect(at.log).toEqual(['web: https://www.flickr.com/photos/danielbuechele/6061409035/', 'web: https://creativecommons.org/licenses/by/2.0/']);
  });

  it('doesn’t hold up sending if the phone can’t open it: the table is readable without it', async () => {
    open(trip);
    await press('Coffee cup');
    act(() => at.loading!.onError());
    expect([at.by.get('Send picture')!.loading, scene(), at.own]).toEqual([false, ['Coffee cup'], null]);
    expect(at.text.join(' ')).not.toContain('can’t be opened');
  });
});

it('lines up the names under the backgrounds, also of one that makes a shorter picture', () => {
  const short: Scene = { ...SCENES[0], id: 'short', name: 'Short one', heading: () => ({ drop: -60, nodes: [] }) };
  (SCENES as Scene[]).push(short);
  open(trip);
  (SCENES as Scene[]).pop();
  expect(at.by.has('Short one')).toBe(true);
  const heights = new Set(at.boxes.map((b) => b.style.height));
  expect(at.boxes.length).toBeGreaterThan(SCENES.length);
  expect([...heights]).toEqual([expect.any(Number)]);
});

it('draws every part of the picture with react-native-svg', () => {
  at.own = 'file:///1.jpg';
  setSceneChoice(at.db, 'trip', 'photo');
  open(trip);
  const flat = (e: any): any[] => (Array.isArray(e) ? e.flatMap(flat) : e?.props ? [e, ...flat(e.props.children)] : []);
  const svg: any = drawing.PictureSvg({ picture: at.shown!, width: 361 });
  expect(svg.props).toMatchObject({ width: 361, viewBox: `0 0 360 ${at.shown!.height}` });
  const parts = flat(svg.props.children);
  expect(parts.length).toBeGreaterThan(50);
  expect(parts.filter((p) => p.props.href?.uri === 'file:///1.jpg')).toHaveLength(2);
  for (const p of parts) expect(p.type).toBeTypeOf('function');
});
