import { View } from 'react-native';
import { getExpense } from '../../db/repo/expenses';
import { useDbQuery } from '../../hooks/useDbQuery';
import { T } from '../../ui/components';
import { radius, space, useTheme } from '../../ui/theme';
import { isConflictRelevant, latestConflictAt } from './conflicts';

/** Read-only notice on an expense that was edited on two phones at once. */
export function ConflictBanner({ expenseId }: { expenseId: string }) {
  const t = useTheme();
  const show = useDbQuery((db) => isConflictRelevant(latestConflictAt(db, expenseId), getExpense(db, expenseId)?.updatedAt), [expenseId]);
  if (!show) return null;
  return (
    <View
      accessibilityRole="alert"
      style={{ backgroundColor: t.chipActive, borderRadius: radius.md, padding: space.md, marginBottom: space.md, flexDirection: 'row', gap: space.sm }}
    >
      <T>⚠️</T>
      <T style={{ flex: 1 }}>Someone else edited this at the same time. Their version was kept; yours is in the history.</T>
    </View>
  );
}
