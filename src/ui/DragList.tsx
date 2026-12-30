/**
 * A scrolling list whose rows are dragged into order by the handle at their right. Built on React
 * Native's own touch handling. For anyone who can't drag, a tap on a row opens Up / Down / To top /
 * To bottom, and screen readers get the same four as actions.
 *
 * Fixed rows, like the heading of a day, can't be moved themselves; others are dragged past them.
 *
 * Movement is plain state, not Animated: a drop shows the new order and puts every row back to its
 * normal place in ONE render, so nothing flickers and no row can get stuck where an animation left it.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentRef, type ReactElement, type ReactNode } from 'react';
import { AccessibilityInfo, PanResponder, Platform, Pressable, ScrollView, View, type ViewStyle } from 'react-native';
import { autoScrollSpeed, clampDrag, landing, moveItem, rowTop, shiftOf, targetIndex } from '../domain/dragList';
import { hapticSelection, hapticTap } from '../lib/haptics';
import { useReducedMotion } from '../lib/motion';
import { Button, T } from './components';
import { space, useTheme } from './theme';

export interface DragItem {
  id: string;
  /** What the buttons call it: "Move Dinner up". */
  name: string;
  /** The whole row in words, for screen readers. Its place in the list is added. */
  label: string;
  /** A heading: it stays where it is, and nothing goes above the one that opens the list. */
  fixed?: boolean;
}

const SLIDE_MS = 130;
/** Until a row has been measured. */
const GUESS = 64;
const HANDLE = 48;
const web = Platform.OS === 'web';
/** Browsers would scroll the page or select text instead of dragging. */
const HANDLE_WEB = (web ? { touchAction: 'none', userSelect: 'none', cursor: 'grab' } : null) as ViewStyle | null;

interface Session {
  ids: string[];
  heights: number[];
  from: number;
  to: number;
  /** The highest place there is: 1 below a heading. */
  first: number;
  /** How far the finger went, and where in the visible part of the list it started. */
  finger: number;
  pointer: number;
  startScroll: number;
}

interface Live {
  heights: Map<string, number>;
  head: number;
  scroll: number;
  viewport: number;
  content: number;
  session: Session | null;
  /** Moves the held row on screen, without rendering the whole list. */
  follow: ((y: number) => void) | null;
  frame: number;
  at: number;
  /** After a button press: scroll by this much, so the row stays under the finger. */
  afterMove: number | null;
  /** This row was just opened: bring its buttons into view once they are laid out. */
  reveal: string | null;
}

export function DragList<I extends DragItem>({
  items,
  renderItem,
  onReorder,
  header,
  footer,
}: {
  items: readonly I[];
  /** Keep it stable (useCallback): rows only render again when it or their item changes. */
  renderItem: (item: I) => ReactNode;
  /** All ids of `items`, in the new order, and the one that was moved. */
  onReorder: (ids: string[], moved: string) => void;
  header?: ReactNode;
  footer?: ReactNode;
}): ReactElement {
  const reduced = useReducedMotion();
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const live = useRef<Live>({ heights: new Map(), head: 0, scroll: 0, viewport: 0, content: 0, session: null, follow: null, frame: 0, at: 0, afterMove: null, reveal: null });
  const [open, setOpen] = useState<string | null>(null);
  // Rows as they were at pick-up: a sync that lands during the drag must not move them under the finger.
  const [drag, setDrag] = useState<{ items: readonly I[]; heights: number[]; from: number; to: number } | null>(null);
  // `epoch` counts drops: every row starts again from its normal place, the dropped one from where it was let go.
  const [drop, setDrop] = useState<{ epoch: number; id: string | null; start: number }>({ epoch: 0, id: null, start: 0 });

  const scrollTo = (y: number, animated = false) => {
    const l = live.current;
    const to = Math.max(0, Math.min(y, l.content - l.viewport));
    l.scroll = to;
    scroller.current?.scrollTo({ y: to, animated });
  };
  const measured = () => items.map((x) => live.current.heights.get(x.id) ?? GUESS);
  const top = items[0]?.fixed ? 1 : 0;

  const follow = () => {
    const l = live.current;
    const s = l.session;
    if (!s) return;
    const y = clampDrag(s.heights, s.from, s.finger + l.scroll - s.startScroll, s.first);
    l.follow?.(y);
    const to = targetIndex(s.heights, s.from, y);
    if (to !== s.to) {
      s.to = to;
      setDrag((d) => d && { ...d, to });
    }
  };

  /** One frame of scrolling while the row is held near an edge. */
  const scrollStep = (time: number) => {
    const l = live.current;
    const s = l.session;
    l.frame = 0;
    if (!s) return;
    const speed = autoScrollSpeed(s.pointer + s.finger, l.viewport);
    if (!speed) return;
    const passed = l.at ? Math.min(32, Math.max(0, time - l.at)) : 16;
    const before = l.scroll;
    l.at = time;
    scrollTo(before + (speed * passed) / 1000);
    if (l.scroll === before && passed > 0) return; // at the end; the next move starts it again
    follow();
    l.frame = requestAnimationFrame(scrollStep);
  };

  const finish = (keep: boolean) => {
    const l = live.current;
    const s = l.session;
    if (!s) return;
    l.session = null;
    cancelAnimationFrame(l.frame);
    l.frame = 0;
    const y = clampDrag(s.heights, s.from, s.finger + l.scroll - s.startScroll, s.first);
    const to = keep ? targetIndex(s.heights, s.from, y) : s.from;
    setDrop((d) => ({ epoch: d.epoch + 1, id: s.ids[s.from], start: y - landing(s.heights, s.from, to) }));
    setDrag(null);
    hapticSelection();
    if (to !== s.from) onReorder(moveItem(s.ids, s.from, to), s.ids[s.from]);
  };

  const actions = {
    grab(id: string) {
      const l = live.current;
      const from = items.findIndex((x) => x.id === id);
      if (l.session || from < 0) return;
      const heights = measured();
      l.at = 0;
      l.session = { ids: items.map((x) => x.id), heights, from, to: from, first: top, finger: 0, pointer: l.head + rowTop(heights, from) + GUESS / 2 - l.scroll, startScroll: l.scroll };
      setDrag({ items, heights, from, to: from });
      hapticTap();
    },
    pull(id: string, dy: number) {
      const l = live.current;
      const s = l.session;
      if (!s || s.ids[s.from] !== id) return;
      s.finger = dy;
      follow();
      if (!l.frame && autoScrollSpeed(s.pointer + dy, l.viewport)) {
        l.at = 0;
        l.frame = requestAnimationFrame(scrollStep);
      }
    },
    letGo(id: string, keep: boolean) {
      const s = live.current.session;
      if (s && s.ids[s.from] === id) finish(keep);
    },
    moveTo(id: string, where: number) {
      const from = items.findIndex((x) => x.id === id);
      const to = Math.max(top, Math.min(where, items.length - 1));
      if (live.current.session || from < 0 || to === from) return;
      live.current.afterMove = landing(measured(), from, to);
      hapticSelection();
      onReorder(moveItem(items.map((x) => x.id), from, to), id);
      const next = moveItem(items, from, to);
      const head = next.slice(0, to).findLast((x) => x.fixed);
      AccessibilityInfo.announceForAccessibility(`Moved to ${head ? `${head.label}, ` : ''}${next.slice(0, to + 1).filter((x) => !x.fixed).length} of ${next.filter((x) => !x.fixed).length}`);
    },
    toggle(id: string) {
      if (live.current.session) return;
      live.current.reveal = open === id ? null : id;
      setOpen(open === id ? null : id);
    },
    measure(id: string, height: number) {
      const l = live.current;
      l.heights.set(id, height);
      if (l.reveal !== id) return;
      l.reveal = null;
      const index = items.findIndex((x) => x.id === id);
      const bottom = l.head + rowTop(measured(), index + 1);
      if (bottom > l.scroll + l.viewport) {
        l.content = Math.max(l.content, bottom);
        scrollTo(bottom - l.viewport, !reduced);
      }
    },
    follow(move: ((y: number) => void) | null) {
      live.current.follow = move;
    },
  };
  // Rows get callbacks that never change, so moving one row doesn't render the other 71.
  const latest = useRef(actions);
  useLayoutEffect(() => {
    latest.current = actions;
  });
  const grab = useCallback((id: string) => latest.current.grab(id), []);
  const pull = useCallback((id: string, dy: number) => latest.current.pull(id, dy), []);
  const letGo = useCallback((id: string, keep: boolean) => latest.current.letGo(id, keep), []);
  const moveTo = useCallback((id: string, where: number) => latest.current.moveTo(id, where), []);
  const toggle = useCallback((id: string) => latest.current.toggle(id), []);
  const measure = useCallback((id: string, height: number) => latest.current.measure(id, height), []);
  const onFollow = useCallback((move: ((y: number) => void) | null) => latest.current.follow(move), []);

  useLayoutEffect(() => {
    const l = live.current;
    if (l.afterMove === null) return;
    const y = l.scroll + l.afterMove;
    l.afterMove = null;
    const to = Math.max(0, Math.min(y, l.content - l.viewport));
    l.scroll = to;
    scroller.current?.scrollTo({ y: to, animated: false });
  }, [items]);

  useEffect(() => {
    const l = live.current;
    return () => {
      l.session = null;
      cancelAnimationFrame(l.frame);
    };
  }, []);

  const shown = drag?.items ?? items;
  const count = shown.filter((x) => !x.fixed).length;
  let place = 0;
  return (
    <ScrollView
      ref={scroller}
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingBottom: space.xl }}
      scrollEnabled={!drag}
      scrollEventThrottle={16}
      onScroll={(e) => {
        if (!live.current.session) live.current.scroll = e.nativeEvent.contentOffset.y;
      }}
      onLayout={(e) => {
        live.current.viewport = e.nativeEvent.layout.height;
      }}
      onContentSizeChange={(_w, h) => {
        live.current.content = h;
      }}
    >
      <View
        onLayout={(e) => {
          live.current.head = e.nativeEvent.layout.height;
        }}
      >
        {header}
      </View>
      {shown.map((item, i) => (
        <Row
          key={item.id}
          item={item}
          index={i}
          first={i <= top}
          last={i === shown.length - 1}
          place={item.fixed ? 0 : ++place}
          count={count}
          renderItem={renderItem as (item: DragItem) => ReactNode}
          held={drag?.from === i}
          shift={drag ? shiftOf(drag.heights, i, drag.from, drag.to) : 0}
          epoch={drop.epoch}
          start={drop.id === item.id ? drop.start : 0}
          instant={reduced}
          open={open === item.id}
          grab={grab}
          pull={pull}
          letGo={letGo}
          moveTo={moveTo}
          toggle={toggle}
          measure={measure}
          onFollow={onFollow}
        />
      ))}
      {footer}
    </ScrollView>
  );
}

/** Slides from `start` (after a drop) or from where it is now to `target`. */
function useSlide(target: number, epoch: number, start: number, instant: boolean): number {
  const [at, setAt] = useState({ epoch, y: 0 });
  const now = useRef(at);
  useEffect(() => {
    const from = now.current.epoch === epoch ? now.current.y : start;
    now.current = { epoch, y: from };
    if (instant || from === target) return;
    let began = 0;
    let frame = requestAnimationFrame(function step(time: number) {
      began ||= time;
      const p = Math.min(1, (time - began) / SLIDE_MS);
      const next = { epoch, y: from + (target - from) * (1 - (1 - p) ** 3) };
      now.current = next;
      setAt(next);
      if (p < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [target, epoch, start, instant]);
  if (instant) return target;
  return at.epoch === epoch ? at.y : start;
}

const Row = memo(function Row({
  item,
  index,
  first,
  last,
  place,
  count,
  renderItem,
  held,
  shift,
  epoch,
  start,
  instant,
  open,
  grab,
  pull,
  letGo,
  moveTo,
  toggle,
  measure,
  onFollow,
}: {
  item: DragItem;
  index: number;
  first: boolean;
  last: boolean;
  /** 1 for the first row that can be moved. */
  place: number;
  count: number;
  renderItem: (item: DragItem) => ReactNode;
  held: boolean;
  shift: number;
  epoch: number;
  start: number;
  instant: boolean;
  open: boolean;
  grab: (id: string) => void;
  pull: (id: string, dy: number) => void;
  letGo: (id: string, keep: boolean) => void;
  moveTo: (id: string, where: number) => void;
  toggle: (id: string) => void;
  measure: (id: string, height: number) => void;
  onFollow: (move: ((y: number) => void) | null) => void;
}) {
  const t = useTheme();
  const { id } = item;
  const slide = useSlide(shift, epoch, start, instant);
  const [pulled, setPulled] = useState({ epoch: -1, y: 0 });
  useEffect(() => {
    if (!held) return;
    onFollow((y) => setPulled({ epoch, y }));
    return () => onFollow(null);
  }, [held, epoch, onFollow]);
  const y = held ? (pulled.epoch === epoch ? pulled.y : 0) : slide;

  const [pan] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => grab(id),
      onPanResponderMove: (_e, g) => pull(id, g.dy),
      onPanResponderRelease: () => letGo(id, true),
      onPanResponderTerminate: () => letGo(id, false),
    }),
  );

  const act = (name: string) => moveTo(id, name === 'up' ? index - 1 : name === 'down' ? index + 1 : name === 'top' ? 0 : Infinity);
  const button = (name: string, title: string, words: string, disabled: boolean) => (
    <Button title={title} accessibilityLabel={`Move ${item.name} ${words}`} variant="secondary" disabled={disabled} onPress={() => act(name)} style={{ minHeight: 46, paddingVertical: 8, paddingHorizontal: space.md, flexGrow: 1 }} />
  );

  if (item.fixed)
    return (
      <View onLayout={(e) => measure(id, e.nativeEvent.layout.height)} accessible accessibilityRole="header" accessibilityLabel={item.label} style={{ paddingHorizontal: space.lg, transform: [{ translateY: y }] }}>
        {renderItem(item)}
      </View>
    );
  return (
    <View
      onLayout={(e) => measure(id, e.nativeEvent.layout.height)}
      style={[
        { paddingHorizontal: space.lg, transform: [{ translateY: y }] },
        held
          ? { zIndex: 2, elevation: 6, backgroundColor: t.panel, borderRadius: t.radius.md, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } }
          : y
            ? { zIndex: start ? 1 : 0 }
            : null,
      ]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'stretch', borderBottomWidth: open || held ? 0 : Math.max(1, t.rule), borderBottomColor: t.border }}>
        <Pressable
          onPress={() => toggle(id)}
          accessibilityRole="button"
          accessibilityLabel={`${item.label}, ${place} of ${count}`}
          accessibilityHint="Shows buttons to move it"
          accessibilityState={{ expanded: open }}
          accessibilityActions={[
            ...(first ? [] : [{ name: 'up', label: 'Move up' }]),
            ...(last ? [] : [{ name: 'down', label: 'Move down' }]),
            ...(first ? [] : [{ name: 'top', label: 'Move to top' }]),
            ...(last ? [] : [{ name: 'bottom', label: 'Move to bottom' }]),
          ]}
          onAccessibilityAction={(e) => act(e.nativeEvent.actionName)}
          style={({ pressed }) => ({ flex: 1, minHeight: 56, justifyContent: 'center', paddingVertical: space.sm, opacity: pressed ? 0.6 : 1 })}
        >
          {renderItem(item)}
        </Pressable>
        <View
          {...pan.panHandlers}
          testID={`drag-${id}`}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[{ width: HANDLE, marginRight: -space.md, alignItems: 'center', justifyContent: 'center', gap: 4 }, HANDLE_WEB]}
        >
          {[0, 1, 2].map((n) => (
            <View key={n} style={{ width: 20, height: t.look === 'station' ? 3 : 2, borderRadius: 2, backgroundColor: held ? t.primary : t.textMuted }} />
          ))}
        </View>
      </View>
      {open ? (
        <View style={{ paddingBottom: space.md, borderBottomWidth: Math.max(1, t.rule), borderBottomColor: t.border }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {button('up', 'Up', 'up', first)}
            {button('down', 'Down', 'down', last)}
            {button('top', 'To top', 'to the top', first)}
            {button('bottom', 'To bottom', 'to the bottom', last)}
          </View>
          <T variant="small" muted accessibilityLiveRegion={web ? 'polite' : undefined} style={{ marginTop: space.xs }}>
            {`${place} of ${count}`}
          </T>
        </View>
      ) : null}
    </View>
  );
});
