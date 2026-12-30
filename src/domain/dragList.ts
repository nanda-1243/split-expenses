/**
 * Where a dragged row of a list is and what that means for the others. Pure geometry over row heights
 * (they differ: long names, large text, an open row), top to bottom. `drag` is how far the row was
 * moved from where it was picked up, in the list's own pixels: the finger plus what the list scrolled.
 */
const sum = (heights: readonly number[], from: number, to: number) => {
  let total = 0;
  for (let i = Math.max(0, from); i < Math.min(to, heights.length); i++) total += heights[i];
  return total;
};

/** Distance from the top of the list to the top of row `index`. */
export const rowTop = (heights: readonly number[], index: number) => sum(heights, 0, index);

/** `drag`, kept so that the row can't leave the list, nor pass row `first`. */
export function clampDrag(heights: readonly number[], from: number, drag: number, first = 0): number {
  return Math.max(-sum(heights, first, from), Math.min(sum(heights, from + 1, heights.length), drag));
}

/** The place the row would take if it were dropped now: it passes a row once its front edge is past that row's middle. */
export function targetIndex(heights: readonly number[], from: number, drag: number): number {
  let to = from;
  let edge = 0; // how far the front edge must go to reach the next row
  if (drag > 0) {
    while (to < heights.length - 1 && drag > edge + heights[to + 1] / 2) edge += heights[++to];
  } else {
    while (to > 0 && -drag > edge + heights[to - 1] / 2) edge += heights[--to];
  }
  return to;
}

/** How far row `index` moves aside while the row from `from` hovers over place `to`. */
export function shiftOf(heights: readonly number[], index: number, from: number, to: number): number {
  if (index > from && index <= to) return -heights[from];
  if (index < from && index >= to) return heights[from];
  return 0;
}

/** How far the row itself ends up from where it was. */
export function landing(heights: readonly number[], from: number, to: number): number {
  return to > from ? sum(heights, from + 1, to + 1) : -sum(heights, to, from);
}

/** `list` with the item at `from` moved to `to`. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  next.splice(Math.max(0, Math.min(to, list.length - 1)), 0, ...next.splice(from, 1));
  return next;
}

/** Height of the strip at the top and bottom where holding a row scrolls the list. */
const EDGE = 84;
const MAX_SPEED = 1100;

/** Pixels per second to scroll (negative = up) with the finger at `pointer` in a list `viewport` high. */
export function autoScrollSpeed(pointer: number, viewport: number): number {
  if (!(viewport > 0)) return 0;
  const edge = Math.min(EDGE, viewport / 4);
  const into = pointer < edge ? pointer - edge : pointer > viewport - edge ? pointer - (viewport - edge) : 0;
  const depth = Math.max(-1, Math.min(1, into / edge));
  return depth * Math.abs(depth) * MAX_SPEED || 0;
}
