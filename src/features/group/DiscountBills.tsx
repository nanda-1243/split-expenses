import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { listExpenses, type ExpenseListItem } from '../../db/repo/expenses';
import { formatMoney } from '../../domain/money';
import { useDbQuery } from '../../hooks/useDbQuery';
import { prettyDate } from '../../lib/dates';
import { Card, Labelled, SectionHeader, T } from '../../ui/components';
import { space, useTheme } from '../../ui/theme';

const FIRST = 6;

/** Pick the bills a discount was on, newest first. The editor shares it in proportion to them. */
export function DiscountBills({
  groupId,
  currency,
  selected,
  onChange,
}: {
  groupId: string;
  currency: string;
  selected: string[];
  onChange: (bills: ExpenseListItem[]) => void;
}) {
  const t = useTheme();
  const [all, setAll] = useState(false);
  const bills = useDbQuery((db, me) => listExpenses(db, me, { groupId, limit: 5000 }).filter((e) => e.amountMinor > 0 && e.currency === currency), [groupId, currency]);
  if (!bills.length) return null;
  const shown = bills.filter((b, i) => all || i < FIRST || selected.includes(b.id));
  const toggle = (id: string) => onChange(bills.filter((b) => (b.id === id ? !selected.includes(id) : selected.includes(b.id))));
  return (
    <>
      <SectionHeader title="Which bills was it off?" />
      <T variant="small" muted style={{ marginBottom: space.sm }}>
        Optional. Pick one or more and the discount is shared the way those bills were. Skip this to split it yourself below.
      </T>
      <Card style={{ paddingVertical: space.xs }}>
        {shown.map((b) => {
          const on = selected.includes(b.id);
          return (
            <Pressable
              key={b.id}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={`Discount on ${b.description}, ${formatMoney(b.amountMinor, currency)}`}
              onPress={() => toggle(b.id)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48 }}
            >
              <View style={{ width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: t.primary, backgroundColor: on ? t.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                {on && <Labelled color={t.primaryText} text="✓" />}
              </View>
              <View style={{ flex: 1 }}>
                <T numberOfLines={1}>{b.description}</T>
                <T variant="small" muted>
                  {prettyDate(b.spentOn)}
                </T>
              </View>
              <T muted>{formatMoney(b.amountMinor, currency)}</T>
            </Pressable>
          );
        })}
        {!all && bills.length > shown.length && (
          <Pressable accessibilityRole="button" onPress={() => setAll(true)} style={{ minHeight: 44, justifyContent: 'center' }}>
            <T color={t.primary}>Show all {bills.length} bills</T>
          </Pressable>
        )}
      </Card>
    </>
  );
}
