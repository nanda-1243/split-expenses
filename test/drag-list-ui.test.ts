/**
 * The drag list as a component: real React, with stand-ins for React Native's views that lay rows out
 * one under the other. What a finger does is played through the handlers the list put on them.
 */
import { act, createElement, useImperativeHandle, useLayoutEffect, useState, type ReactNode, type Ref } from 'react';
// @ts-expect-error react-dom is here for react-native-web; its types aren't installed
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installMiniDom } from './support/miniDom';

type Props = Record<string, any>;
const VIEWPORT = 400;
const HEAD = 40;
const ui = {
  /** testID or accessibilityLabel -> the props it was last drawn with */
  props: new Map<string, Props>(),
  heights: {} as Record<string, number>,
  scrollEnabled: true,
  scrolls: [] as number[],
  said: [] as string[],
  scroll: null as Props | null,
};
let reduced = false;
let frames: ((t: number) => void)[] = [];
let time = 0;

vi.mock('react-native', () => {
  const record = (p: Props) => {
    const key = p.testID ?? p.accessibilityLabel;
    if (key) ui.props.set(key, p);
  };
  const View = (p: Props) => {
    record(p);
    // Rows and the header report a height, as they do after layout on a phone.
    useLayoutEffect(() => {
      const row = JSON.stringify(p.children, (k, v) => (k === '_owner' || k === '_store' ? undefined : typeof v === 'function' ? undefined : v)) ?? '';
      const id = /"drag-([^"]+)"/.exec(row)?.[1];
      p.onLayout?.({ nativeEvent: { layout: { height: id ? (ui.heights[id] ?? 60) : HEAD } } });
      if (id) ui.props.set(`row-${id}`, p);
    });
    return createElement('div', null, p.children as ReactNode);
  };
  const ScrollView = (p: Props) => {
    ui.scroll = p;
    ui.scrollEnabled = p.scrollEnabled !== false;
    useImperativeHandle(p.ref as Ref<unknown>, () => ({
      scrollTo: ({ y }: { y: number }) => {
        ui.scrolls.push(y);
      },
    }));
    useLayoutEffect(() => {
      p.onLayout?.({ nativeEvent: { layout: { height: VIEWPORT } } });
    });
    return createElement('div', null, p.children as ReactNode);
  };
  const Pressable = (p: Props) => {
    record(p);
    return createElement('div', null, p.children as ReactNode);
  };
  return {
    View,
    ScrollView,
    Pressable,
    Platform: { OS: 'android' },
    AccessibilityInfo: { announceForAccessibility: (s: string) => ui.said.push(s) },
    // Hands the callbacks through, so a test can play the gesture.
    PanResponder: { create: (c: Props) => ({ panHandlers: { gesture: c } }) },
  };
});
vi.mock('../src/ui/components', () => ({
  Button: (p: Props) => {
    ui.props.set(p.accessibilityLabel, p);
    return createElement('button', null, p.title);
  },
  T: (p: Props) => createElement('span', null, p.children as ReactNode),
}));
vi.mock('../src/ui/theme', () => ({ space: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 }, useTheme: () => ({ look: 'bahi', form: { boldIcons: false }, radius: { md: 4 }, rule: 1 }) }));
vi.mock('../src/lib/haptics', () => ({ hapticSelection: () => {}, hapticTap: () => {} }));
vi.mock('../src/lib/motion', () => ({ useReducedMotion: () => reduced }));

const { DragList } = await import('../src/ui/DragList');

/** Capitals are headings. */
const item = (id: string) => (/^[A-Z]/.test(id) ? { id, name: '', label: `Day ${id}`, fixed: true } : { id, name: `Bill ${id}`, label: `Bill ${id}, 26 December` });
let order: string[] = [];
let moved: string[] = [];
let setIds: (ids: string[]) => void = () => {};
const renders = new Map<string, number>();
const renderItem = (x: { id: string }) => {
  renders.set(x.id, (renders.get(x.id) ?? 0) + 1);
  return x.id;
};

function mount(ids: string[]) {
  const root = createRoot(installMiniDom());
  function Host() {
    const [now, set] = useState(ids);
    setIds = set;
    order = now;
    return createElement(DragList, { items: now.map(item), renderItem, onReorder: (next: string[], id: string) => (set(next), moved.push(id)) });
  }
  act(() => root.render(createElement(Host)));
  act(() => ui.scroll!.onContentSizeChange(320, HEAD + ids.reduce((a, id) => a + (ui.heights[id] ?? 60), 0) + 24));
  return root;
}

/** How far a row is drawn from its normal place. */
const y = (id: string) => ui.props.get(`row-${id}`)!.style[0].transform[0].translateY as number;
const gesture = (id: string) => ui.props.get(`drag-${id}`)!.gesture as Props;
const grab = (id: string) => act(() => gesture(id).onPanResponderGrant({}, { dy: 0 }));
const pull = (id: string, dy: number) => act(() => gesture(id).onPanResponderMove({}, { dy }));
const drop = (id: string) => act(() => gesture(id).onPanResponderRelease({}, {}));
function tick(n = 1, ms = 16) {
  for (let i = 0; i < n; i++)
    act(() => {
      time += ms;
      const due = frames;
      frames = [];
      due.forEach((f) => f(time));
    });
}
const press = (label: string) => act(() => ui.props.get(label)!.onPress());
const row = (id: string) => [...ui.props.entries()].filter(([k]) => k.startsWith(`Bill ${id}, `)).pop()![1];

beforeEach(() => {
  Object.assign(ui, { props: new Map(), heights: {}, scrolls: [], said: [], scroll: null, scrollEnabled: true });
  reduced = false;
  frames = [];
  time = 1000;
  renders.clear();
  moved = [];
  globalThis.requestAnimationFrame = (f) => frames.push(f as (t: number) => void) && frames.length;
  globalThis.cancelAnimationFrame = (n) => {
    if (n) frames[n - 1] = () => {};
  };
});

describe('dragging', () => {
  it('the row follows the finger, the others make room, and dropping reorders', () => {
    mount(['a', 'b', 'c', 'd']);
    grab('a');
    expect(ui.scrollEnabled).toBe(false);
    pull('a', 100);
    expect(y('a')).toBe(100);
    tick(20);
    expect([y('b'), y('c'), y('d')]).toEqual([-60, -60, 0]);
    expect(order).toEqual(['a', 'b', 'c', 'd']); // nothing changes before the drop
    drop('a');
    expect(order).toEqual(['b', 'c', 'a', 'd']);
    expect(ui.scrollEnabled).toBe(true);
    // The very render with the new order: neighbours at their normal place, the row still under the finger.
    expect([y('b'), y('c'), y('d'), y('a')]).toEqual([0, 0, 0, -20]);
    tick(20);
    expect(y('a')).toBe(0);
  });

  it('works again after a drop, upwards, and can’t leave the list', () => {
    mount(['a', 'b', 'c']);
    for (const [id, dy, want] of [['a', 9000, 'bca'], ['a', -9000, 'abc'], ['b', -40, 'bac']] as const) {
      grab(id);
      pull(id, dy);
      expect(Math.abs(y(id))).toBeLessThanOrEqual(120);
      drop(id);
      tick(20);
      expect(order.join('')).toBe(want);
      expect(['a', 'b', 'c'].map(y)).toEqual([0, 0, 0]);
    }
  });

  it('a small move or a cancelled one changes nothing', () => {
    mount(['a', 'b', 'c']);
    grab('b');
    pull('b', 20);
    drop('b');
    tick(20);
    grab('b');
    pull('b', 100);
    act(() => gesture('b').onPanResponderTerminate({}, {}));
    tick(20);
    expect(order).toEqual(['a', 'b', 'c']);
    expect(['a', 'b', 'c'].map(y)).toEqual([0, 0, 0]);
    expect(gesture('b').onPanResponderTerminationRequest()).toBe(false);
  });

  it('a second finger on another handle is ignored', () => {
    mount(['a', 'b', 'c']);
    grab('a');
    grab('c');
    pull('c', -200);
    drop('c');
    expect(order).toEqual(['a', 'b', 'c']);
    pull('a', 70);
    drop('a');
    expect(order).toEqual(['b', 'a', 'c']);
  });

  it('a friend’s bill that arrives mid-drag doesn’t move anything until the drop', () => {
    mount(['a', 'b', 'c']);
    grab('a');
    act(() => setIds(['new', 'a', 'b', 'c']));
    pull('a', 70);
    expect(ui.props.has('row-new')).toBe(false);
    drop('a');
    expect(order).toEqual(['b', 'a', 'c']); // the screen puts the new one back in: applyOrder
  });

  it('held at the bottom edge, the list scrolls to its end and the row goes with it', () => {
    const ids = Array.from({ length: 72 }, (_, i) => `r${i}`);
    mount(ids);
    grab('r2');
    pull('r2', 210);
    expect(ui.scrolls).toEqual([]);
    pull('r2', 235); // 40 + 120 + 32 + 235: past the bottom edge
    tick(900);
    const end = HEAD + 72 * 60 + 24 - VIEWPORT;
    expect(ui.scrolls[ui.scrolls.length - 1]).toBe(end);
    expect(ui.scrolls.every((s, i) => !i || s >= ui.scrolls[i - 1])).toBe(true);
    expect(frames).toHaveLength(0); // and stops there
    expect(y('r2')).toBe(69 * 60); // the finger is further, but the row stops at the end of the list
    drop('r2');
    expect(order[71]).toBe('r2');
    expect([...order].sort()).toEqual([...ids].sort());
  });

  it('moving over one row doesn’t draw all 72 again', () => {
    const ids = Array.from({ length: 72 }, (_, i) => `r${i}`);
    mount(ids);
    renders.clear();
    grab('r1');
    pull('r1', 10);
    pull('r1', 50);
    pull('r1', 60);
    expect(new Set(renders.keys())).toEqual(new Set(['r1', 'r2']));
  });

  it('with reduced motion everything jumps straight into place', () => {
    reduced = true;
    mount(['a', 'b', 'c']);
    grab('a');
    pull('a', 70);
    expect([y('b'), y('c')]).toEqual([-60, 0]);
    drop('a');
    expect(['a', 'b', 'c'].map(y)).toEqual([0, 0, 0]);
    expect(frames).toHaveLength(0);
  });

  it('leaving the screen mid-drag stops the scrolling', () => {
    const root = mount(Array.from({ length: 30 }, (_, i) => `r${i}`));
    grab('r2');
    pull('r2', 240);
    tick(3);
    act(() => root.unmount());
    const before = ui.scrolls.length;
    tick(5);
    expect(ui.scrolls).toHaveLength(before);
  });
});

describe('without dragging', () => {
  it('a tap opens the four buttons; they move the row and the list scrolls along', () => {
    ui.heights = { b: 90 };
    mount(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']);
    act(() => row('a').onPress());
    expect(row('a').accessibilityState).toEqual({ expanded: true });
    expect(ui.props.get('Move Bill a up')).toMatchObject({ disabled: true });
    expect(ui.props.get('Move Bill a to the top')).toMatchObject({ disabled: true });
    press('Move Bill a down');
    expect(order.slice(0, 3)).toEqual(['b', 'a', 'c']);
    expect(ui.scrolls.pop()).toBe(90); // b is 90 high: a stays under the finger
    expect(ui.said).toEqual(['Moved to 2 of 10']);
    press('Move Bill a to the bottom');
    expect(order[9]).toBe('a');
    expect(ui.props.get('Move Bill a down')).toMatchObject({ disabled: true });
    press('Move Bill a up');
    press('Move Bill a to the top');
    expect(order[0]).toBe('a');
    expect(ui.scrolls.pop()).toBe(0);
    expect(ui.said.pop()).toBe('Moved to 1 of 10');
  });

  it('screen readers get the place in the list and only the moves that are possible', () => {
    mount(['a', 'b', 'c']);
    const names = (id: string) => row(id).accessibilityActions.map((x: { label: string }) => x.label);
    expect(names('a')).toEqual(['Move down', 'Move to bottom']);
    expect(names('b')).toEqual(['Move up', 'Move down', 'Move to top', 'Move to bottom']);
    expect(names('c')).toEqual(['Move up', 'Move to top']);
    expect(ui.props.has('Bill b, 26 December, 2 of 3')).toBe(true);
    act(() => row('c').onAccessibilityAction({ nativeEvent: { actionName: 'top' } }));
    expect(order).toEqual(['c', 'a', 'b']);
    expect(ui.props.has('Bill c, 26 December, 1 of 3')).toBe(true);
  });
});

describe('headings between the rows', () => {
  const headY = (id: string) => ui.props.get(`Day ${id}`)!.style.transform[0].translateY as number;

  it('a row is dragged past a heading, which makes room; nothing goes above the first one', () => {
    mount(['A', 'a', 'b', 'B', 'c']);
    expect(ui.props.has('drag-A')).toBe(false);
    grab('b');
    pull('b', 30);
    tick(20);
    expect(headY('B')).toBe(-60); // b now belongs to B
    drop('b');
    expect(order).toEqual(['A', 'a', 'B', 'b', 'c']);
    tick(20);
    grab('c');
    pull('c', -9000);
    expect(y('c')).toBe(-(60 + 40 + 60));
    drop('c');
    expect(order).toEqual(['A', 'c', 'a', 'B', 'b']);
    expect(moved).toEqual(['b', 'c']);
    expect(headY('A')).toBe(0);
  });

  it('buttons: Up from the first place of a day goes to the day above; places count the bills and name the day', () => {
    mount(['A', 'a', 'B', 'b', 'C']);
    expect(ui.props.get('Day A')).toMatchObject({ accessibilityRole: 'header' });
    expect(ui.props.has('Bill b, 26 December, 2 of 2')).toBe(true);
    act(() => row('a').onPress());
    expect(ui.props.get('Move Bill a up')).toMatchObject({ disabled: true });
    act(() => row('b').onPress());
    press('Move Bill b up');
    expect(order).toEqual(['A', 'a', 'b', 'B', 'C']);
    expect(ui.said.pop()).toBe('Moved to Day A, 2 of 2');
    press('Move Bill b to the top');
    expect(order).toEqual(['A', 'b', 'a', 'B', 'C']);
    press('Move Bill b to the bottom');
    expect(order).toEqual(['A', 'a', 'B', 'C', 'b']);
    expect(ui.said.pop()).toBe('Moved to Day C, 2 of 2');
    expect(ui.props.get('Move Bill b down')).toMatchObject({ disabled: true });
    expect(moved).toEqual(['b', 'b', 'b']);
  });
});
