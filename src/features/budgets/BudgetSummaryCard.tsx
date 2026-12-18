/**
 * Budgets at a glance for the Insights screen. Props: `month` (YYYY-MM) and optional `limit`
 * (default 4 rows, worst first). With no budgets it offers to set one; it never nags.
 */
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { budgetProgress } from '../../db/queries/budgets';
import { useDbQuery } from '../../hooks/useDbQuery';
import { todayIso } from '../../lib/dates';
import { Card, SectionHeader, T } from '../../ui/components';
import { space, useTheme } from '../../ui/theme';
import { BudgetBar } from './BudgetBar';

const RANK = { over: 0, warn: 1, ok: 2 } as const;

export function BudgetSummaryCard({ month, limit = 4 }: { month: string; limit?: number }) {
  const t = useTheme();
  const today = todayIso();
  const rows = useDbQuery((db, me) => budgetProgress(db, me, month, today), [month, today]);
  const isCurrent = today.slice(0, 7) === month;
  const sorted = [...rows].sort((a, b) => RANK[a.status] - RANK[b.status] || b.pct - a.pct);
  const manage = (
    <Pressable onPress={() => router.push('/budgets')} accessibilityRole="button" accessibilityLabel="Manage budgets" hitSlop={8}>
      <T variant="small" color={t.primary} style={{ fontWeight: '600' }}>
        {rows.length ? 'Manage ›' : 'Set one ›'}
      </T>
    </Pressable>
  );
  return (
    <View>
      <SectionHeader title="Budgets" right={manage} />
      <Card>
        {rows.length === 0 ? (
          <T muted>Set a monthly limit for all spending or a category, and see how you’re pacing. Only your share counts.</T>
        ) : (
          <>
            {sorted.slice(0, limit).map((p) => (
              <BudgetBar key={p.budget.id} p={p} isCurrentMonth={isCurrent} />
            ))}
            {sorted.length > limit ? (
              <T variant="small" muted style={{ marginTop: space.xs }}>
                +{sorted.length - limit} more
              </T>
            ) : null}
          </>
        )}
      </Card>
    </View>
  );
}
