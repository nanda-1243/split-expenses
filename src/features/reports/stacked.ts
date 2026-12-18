/**
 * Shapes category × month totals into stacked-bar columns: the top N
 * categories across the whole window keep their own colour; the rest fold
 * into one "Other" series, so every month stacks the same series in the same
 * order (largest at the bottom).
 */

export interface CategoryMonthRow {
  ym: string;
  category_id: string;
  name: string;
  icon: string;
  color: string;
  total: number;
}

export interface StackSeries {
  key: string;
  /** Legend text, with the category emoji. */
  label: string;
  /** Plain name for screen readers. */
  name: string;
  color: string;
  total: number;
}

export interface StackColumn {
  ym: string;
  total: number;
  /** One value per series, in `series` order (zeros included). */
  values: number[];
}

export interface StackedData {
  series: StackSeries[];
  columns: StackColumn[];
  max: number;
}

export const OTHER_KEY = '__other';
export const OTHER_COLOR = '#94A3B8';

export function stackCategoryMonths(rows: CategoryMonthRow[], months: string[], topN = 5): StackedData {
  const totals = new Map<string, StackSeries>();
  for (const r of rows) {
    if (r.total <= 0 || !months.includes(r.ym)) continue;
    const s = totals.get(r.category_id) ?? { key: r.category_id, label: `${r.icon} ${r.name}`, name: r.name, color: r.color, total: 0 };
    s.total += r.total;
    totals.set(r.category_id, s);
  }
  const ranked = [...totals.values()].sort((a, b) => b.total - a.total || a.key.localeCompare(b.key));
  // Folding a single leftover category into "Other" would just rename it: keep it.
  const keep = ranked.length <= topN + 1 ? ranked : ranked.slice(0, topN);
  const rest = ranked.slice(keep.length);
  const series: StackSeries[] = [...keep];
  if (rest.length) {
    series.push({ key: OTHER_KEY, label: `Other (${rest.length})`, name: 'Other', color: OTHER_COLOR, total: rest.reduce((a, s) => a + s.total, 0) });
  }
  const index = new Map(series.map((s, i) => [s.key, i]));
  const otherIdx = index.get(OTHER_KEY);

  const byMonth = new Map(months.map((ym) => [ym, new Array<number>(series.length).fill(0)]));
  for (const r of rows) {
    const vals = byMonth.get(r.ym);
    if (!vals || r.total <= 0) continue;
    const i = index.get(r.category_id) ?? otherIdx;
    if (i !== undefined) vals[i] += r.total;
  }
  const columns = months.map((ym) => {
    const values = byMonth.get(ym)!;
    return { ym, values, total: values.reduce((a, v) => a + v, 0) };
  });
  return { series, columns, max: Math.max(0, ...columns.map((c) => c.total)) };
}
