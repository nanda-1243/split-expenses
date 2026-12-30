/**
 * "Fix timeline": the members drag a group's entries into the order they happened, under the day they
 * happened on, and every entry gets a date and time that says so. Pure.
 *
 * The list on screen is a list of ROWS: day headings ("day:2026-12-26") and entry ids, newest or oldest
 * first. An entry belongs to the heading above it. Only entries are ever moved.
 *
 * What changes is as little as possible. In this order of priority:
 *   1. a time somebody set stays, unless its own entry was moved;
 *   2. an entry without a time stays without one, unless it has to come after one that has a time
 *      (within a day, entries without a time come first);
 *   3. a moved entry keeps its own time where that fits.
 * A new time lies between those of the entries above and below it. A set time that has to give way moves
 * by as few minutes as possible.
 */
import { byEntry, byTime, type Moment } from './expenseOrder';
import { isClock, makeClock } from './clock';

export interface TimelineFix {
  id: string;
  date: string;
  time: string | null;
}

const HEAD = 'day:';
export const dayRow = (date: string) => HEAD + date;
/** The date of a heading row, null for an entry. */
export const rowDay = (row: string) => (row.startsWith(HEAD) ? row.slice(HEAD.length) : null);

/** The entries by time under their days. `days` are there too when they are empty, to drag an entry to. */
export function timelineRows(entries: readonly Moment[], oldestFirst: boolean, days: readonly string[] = []): string[] {
  const byDay = new Map<string, Moment[]>(days.map((d) => [d, []]));
  for (const e of entries) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);
  const turn = <X>(xs: X[]) => (oldestFirst ? xs : xs.reverse());
  return turn([...byDay.keys()].sort()).flatMap((d) => [dayRow(d), ...turn(byDay.get(d)!.sort(byTime)).map((e) => e.id)]);
}

/**
 * `start` with the `moved` entries where they were put in `dragged`: right below the row that was above
 * them there. So an entry a friend adds or moves meanwhile stands at its own time, not where the finger
 * happened to leave a gap. All headings of `dragged` have to be in `start`.
 */
export function placeMoved(start: readonly string[], dragged: readonly string[], moved: ReadonlySet<string>): string[] {
  const here = new Set(start);
  const rows = start.filter((r) => !moved.has(r));
  const placed = new Set(rows);
  dragged.forEach((id, i) => {
    if (!moved.has(id) || !here.has(id)) return;
    let above = i - 1;
    while (above >= 0 && !placed.has(dragged[above])) above--;
    rows.splice(rows.indexOf(dragged[above]) + 1, 0, id);
    placed.add(id);
  });
  return rows;
}

/** The entries whose date or time has to change for `rows` to be their order in time. */
export function fixTimeline(rows: readonly string[], entries: ReadonlyMap<string, Moment>, moved: ReadonlySet<string>, oldestFirst: boolean, now?: { date: string; time: string }): TimelineFix[] {
  const days: { date: string; list: Moment[] }[] = [];
  for (const row of rows) {
    const date = rowDay(row);
    if (date) days.push({ date, list: [] });
    else if (days.length && entries.has(row)) days[days.length - 1].list.push(entries.get(row)!);
  }
  return days.flatMap(({ date, list }) => {
    if (!list.some((e) => moved.has(e.id))) return [];
    if (!oldestFirst) list.reverse();
    const times = dayTimes(list, moved, now?.date === date ? toMinute(now.time) : null);
    return list.flatMap((e, i) => (e.date === date && (e.time || null) === times[i] ? [] : [{ id: e.id, date, time: times[i] }]));
  });
}

const DAY = 24 * 60;
/** Where times go on a day that has none: between 9 am and 9 pm. */
const MORNING = 9 * 60;
const EVENING = 21 * 60;
const NONE = -1;
const toMinute = (t: string | null | undefined) => (isClock(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : NONE);
/** More than one day's entries, so that one change of a higher priority outweighs all of the lower ones. */
const HEAVY = 10_000;

/** The time each entry of one day gets, in the order they happened. */
function dayTimes(list: readonly Moment[], moved: ReadonlySet<string>, now: number | null): (string | null)[] {
  const n = list.length;
  const own = list.map((e) => toMinute(e.time));
  // Two neighbours may share a minute if they were entered in this order: that decides between them everywhere.
  const mayShare = list.map((e, i) => i > 0 && byEntry(list[i - 1], e) < 0);
  const fits = (a: number, b: number, i: number) => a < b || (a === b && mayShare[i]);
  if (own.every((v, i) => !i || fits(own[i - 1], v, i))) return list.map((e) => e.time || null);

  // Which entries keep what they have? The cheapest chain of keepers with enough minutes between each two
  // for the entries that get a new time. steps[i] - steps[k]: the minutes the entries k..i take at least.
  const steps = [0];
  const cost = [0]; // of giving a new time to all entries before i
  list.forEach((e, i) => {
    if (i) steps.push(steps[i - 1] + (mayShare[i] ? 0 : 1));
    const timed = own[i] !== NONE;
    cost.push(cost[i] + (moved.has(e.id) ? (timed ? 1 : 0) : timed ? HEAVY * HEAVY : HEAVY));
  });
  /** Can i be the first keeper after k? -1 and n stand for the start and the end of the day. */
  const room = (k: number, i: number) => {
    const between = i - k - 1;
    const from = k < 0 ? NONE : own[k];
    const to = i === n ? DAY - 1 : own[i];
    const last = i === n ? n - 1 : i;
    if (from !== NONE) return to !== NONE && to - from >= steps[last] - steps[k];
    if (!between) return i === n || to !== NONE || k < 0 || mayShare[i];
    return to !== NONE && to >= steps[last] - steps[k + 1];
  };
  const best = [0]; // best[i + 1]: cheapest way to have i as a keeper
  const prev: number[] = [];
  for (let i = 0; i <= n; i++) {
    let found = Infinity;
    for (let k = i - 1; k >= -1; k--) {
      const c = best[k + 1] + cost[i] - cost[k + 1];
      if (c < found && room(k, i)) {
        found = c;
        prev[i] = k;
      }
    }
    // A moved entry without a time gets one, if other entries have to change anyway.
    best.push(found + (i < n && own[i] === NONE && moved.has(list[i].id) ? 1 : 0));
  }

  const out = list.map((e) => e.time || null);
  for (let i = n; i >= 0; i = prev[i]) {
    const k = prev[i] ?? -1;
    const gap = list.slice(k + 1, i);
    if (!gap.length) continue;
    const from = k < 0 ? NONE : own[k];
    const to = i === n ? NONE : own[i];
    const pushed = gap.map((e, j) => (moved.has(e.id) ? NONE : own[k + 1 + j]));
    const times = (pushed.every((t) => t === NONE) && spread(from, to, gap.length, now)) || squeeze(from, to, pushed, (j) => mayShare[k + 1 + j]);
    times.forEach((t, j) => (out[k + 1 + j] = makeClock(Math.floor(t / 60), t % 60)));
  }
  return out;
}

/**
 * `count` minutes after `from` and before `to` (NONE: nothing there), evenly, and at most an hour apart
 * where one side is open. null when there isn't a minute for each.
 */
function spread(from: number, to: number, count: number, now: number | null): number[] | null {
  const wide = 60 * (count + 1);
  let [a, b] = [from, to];
  if (to === NONE) {
    b = from === NONE ? EVENING : Math.min(DAY, from + wide);
    // Nothing of today has happened later than now.
    if (now !== null && now < b && now - Math.max(from, 0) > count) b = now;
  }
  if (from === NONE) a = Math.max(NONE, to === NONE ? Math.min(MORNING, b - wide) : b - wide);
  if (b - a <= count) return null;
  const step = (b - a) / (count + 1);
  return Array.from({ length: count }, (_, j) => (step < 10 ? Math.floor(a + step * (j + 1)) : Math.round((a + step * (j + 1)) / 5) * 5));
}

/** Minute after minute, sharing one where that keeps the order, and each as close to its `wanted` time as that allows. */
function squeeze(from: number, to: number, wanted: readonly number[], mayShare: (j: number) => boolean): number[] {
  const out: number[] = [];
  wanted.forEach((want, j) => {
    const before = j ? out[j - 1] : from;
    out.push(Math.max(want, before === NONE ? 0 : before + (mayShare(j) ? 0 : 1)));
  });
  let after = to;
  for (let j = out.length - 1; j >= 0; j--) {
    const latest = after === NONE ? DAY - 1 : after - (mayShare(j + 1) ? 0 : 1);
    after = out[j] = Math.max(0, Math.min(out[j], latest));
  }
  return out;
}
