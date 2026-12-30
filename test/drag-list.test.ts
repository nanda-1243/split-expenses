import { describe, expect, it } from 'vitest';
import { autoScrollSpeed, clampDrag, landing, moveItem, rowTop, shiftOf, targetIndex } from '../src/domain/dragList';
import { mulberry32 } from './helpers';

const even = [60, 60, 60, 60, 60];
const mixed = [60, 140, 40, 90];

describe('where a dragged row lands', () => {
  it('stays put until its front edge passes the middle of the next row', () => {
    for (const d of [0, 30, -30]) expect(targetIndex(even, 2, d)).toBe(2);
    expect(targetIndex(even, 2, 31)).toBe(3);
    expect(targetIndex(even, 2, -31)).toBe(1);
  });

  it('reaches the first and the last place, and no further', () => {
    expect(targetIndex(even, 2, 100_000)).toBe(4);
    expect(targetIndex(even, 2, -100_000)).toBe(0);
    expect(targetIndex(even, 0, -500)).toBe(0);
    expect(targetIndex(even, 4, 500)).toBe(4);
    expect(targetIndex([60], 0, 500)).toBe(0);
  });

  it('goes by each row’s own height', () => {
    expect(targetIndex(mixed, 0, 70)).toBe(0);
    expect(targetIndex(mixed, 0, 71)).toBe(1);
    expect(targetIndex(mixed, 0, 161)).toBe(2);
    expect(targetIndex(mixed, 3, -21)).toBe(2);
    expect(targetIndex(mixed, 3, -110)).toBe(2);
    expect(targetIndex(mixed, 3, -111)).toBe(1);
  });

  it('keeps the row inside the list', () => {
    expect(clampDrag(mixed, 1, 9999)).toBe(130);
    expect(clampDrag(mixed, 1, -9999)).toBe(-60);
    expect(clampDrag(mixed, 1, 12)).toBe(12);
    expect(clampDrag([50], 0, 40)).toBe(0);
    expect(clampDrag(mixed, 3, -9999, 1)).toBe(-180); // below a heading
    expect(targetIndex(mixed, 3, clampDrag(mixed, 3, -9999, 1))).toBe(1);
  });

  it('the others move aside by the height of the dragged row, only between start and target', () => {
    expect([0, 1, 2, 3].map((i) => shiftOf(mixed, i, 0, 2))).toEqual([0, -60, -60, 0]);
    expect([0, 1, 2, 3].map((i) => shiftOf(mixed, i, 3, 1))).toEqual([0, 90, 90, 0]);
    expect([0, 1, 2, 3].map((i) => shiftOf(mixed, i, 2, 2))).toEqual([0, 0, 0, 0]);
  });

  it('moves one item and keeps the rest', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveItem(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'b', 'c']);
    expect(moveItem(['a', 'b', 'c'], 0, 99)).toEqual(['b', 'c', 'a']);
    expect(moveItem(['a', 'b', 'c'], 2, -5)).toEqual(['c', 'a', 'b']);
  });

  it('72 rows of any height: what the finger saw is exactly what the new order looks like', () => {
    const rnd = mulberry32(72);
    for (let round = 0; round < 200; round++) {
      const heights = Array.from({ length: 72 }, () => 48 + Math.floor(rnd() * 120));
      const from = Math.floor(rnd() * 72);
      const drag = clampDrag(heights, from, (rnd() - 0.5) * 12_000);
      const to = targetIndex(heights, from, drag);
      const next = moveItem(heights.map((_, i) => i), from, to);
      const nextHeights = next.map((i) => heights[i]);
      next.forEach((i, place) => {
        const moved = i === from ? landing(heights, from, to) : shiftOf(heights, i, from, to);
        expect(rowTop(heights, i) + moved).toBe(rowTop(nextHeights, place));
      });
    }
  });
});

describe('scrolling while a row is held near the edge', () => {
  it('scrolls only near the edges, faster closer to them', () => {
    expect(autoScrollSpeed(300, 600)).toBe(0);
    expect(autoScrollSpeed(100, 600)).toBe(0);
    expect(autoScrollSpeed(60, 600)).toBeLessThan(0);
    expect(autoScrollSpeed(10, 600)).toBeLessThan(autoScrollSpeed(60, 600));
    expect(autoScrollSpeed(590, 600)).toBeGreaterThan(autoScrollSpeed(540, 600));
    expect(autoScrollSpeed(540, 600)).toBeGreaterThan(0);
  });

  it('has a top speed past the edge, and needs a measured list', () => {
    expect(autoScrollSpeed(-5000, 600)).toBe(autoScrollSpeed(0, 600));
    expect(autoScrollSpeed(5000, 600)).toBe(autoScrollSpeed(600, 600));
    expect(autoScrollSpeed(10, 0)).toBe(0);
  });

  it('a short list (landscape) keeps a calm middle', () => {
    expect(autoScrollSpeed(100, 200)).toBe(0);
    expect(autoScrollSpeed(195, 200)).toBeGreaterThan(0);
  });
});
