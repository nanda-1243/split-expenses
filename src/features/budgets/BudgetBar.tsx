/**
 * One budget's progress: label, spent / limit, a bar with the month-end projection marked, and a
 * status line. Colour is never the only signal: the status is also spelled out in text.
 */
import { View } from 'react-native';
import type { BudgetProgress } from '../../db/queries/budgets';
import { formatMoney } from '../../domain/money';
import { T } from '../../ui/components';
import { font, radius, space, useTheme } from '../../ui/theme';

export function budgetLabel(p: BudgetProgress): string {
  return p.budget.categoryId ? `${p.budget.categoryIcon ?? '•'} ${p.budget.categoryName ?? 'Category'}` : '🧮 All spending';
}

export function budgetStatusText(p: BudgetProgress, isCurrentMonth: boolean): string {
  const cur = p.budget.currency;
  if (p.status === 'over') return `Over by ${formatMoney(p.spentMinor - p.amountMinor, cur)}`;
  if (isCurrentMonth && p.projectedMinor > p.amountMinor) return `On pace for ${formatMoney(p.projectedMinor, cur)}`;
  return `${formatMoney(Math.max(0, p.remainingMinor), cur)} left`;
}

export function BudgetBar({ p, isCurrentMonth }: { p: BudgetProgress; isCurrentMonth: boolean }) {
  const t = useTheme();
  const color = p.status === 'over' ? t.danger : p.status === 'warn' ? t.owe : t.primary;
  const fill = Math.min(1, p.pct);
  const projected = isCurrentMonth && p.amountMinor > 0 ? Math.min(1, p.projectedMinor / p.amountMinor) : 0;
  const cur = p.budget.currency;
  const label = budgetLabel(p);
  const status = budgetStatusText(p, isCurrentMonth);
  return (
    <View
      accessible
      accessibilityLabel={`${label.replace(/^\S+\s/, '')} budget: ${formatMoney(p.spentMinor, cur)} of ${formatMoney(p.amountMinor, cur)} spent, ${Math.round(p.pct * 100)} percent. ${status}.`}
      style={{ paddingVertical: space.sm }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <T numberOfLines={1} style={{ flex: 1, marginRight: space.sm }}>
          {label}
        </T>
        <T variant="small" style={font.money}>
          {formatMoney(p.spentMinor, cur)}
          <T variant="small" muted>{` / ${formatMoney(p.amountMinor, cur)}`}</T>
        </T>
      </View>
      <View style={{ height: 8, borderRadius: radius.pill, backgroundColor: t.chip, marginTop: 6, overflow: 'hidden' }}>
        {projected > fill ? (
          <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${projected * 100}%`, backgroundColor: color, opacity: 0.25 }} />
        ) : null}
        <View style={{ width: `${fill * 100}%`, height: '100%', backgroundColor: color, borderRadius: radius.pill }} />
      </View>
      <T variant="small" color={p.status === 'ok' ? t.textMuted : color} style={{ marginTop: 4 }}>
        {p.status === 'over' ? '⚠︎ ' : p.status === 'warn' ? '● ' : ''}
        {status}
      </T>
    </View>
  );
}
