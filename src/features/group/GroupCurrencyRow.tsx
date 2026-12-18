/**
 * Group default currency (group Settings). New expenses in the group start in this currency;
 * existing expenses keep their own currency and rate, and balances stay per currency.
 */
import { and, count, eq, isNull, ne } from 'drizzle-orm';
import { useState } from 'react';
import { View } from 'react-native';
import { getDb } from '../../db/client';
import { getBaseCurrency } from '../../db/repo/fx';
import { updateGroup } from '../../db/repo/groups';
import { expenses, type Group } from '../../db/schema';
import { currencyInfo } from '../../domain/currencies';
import { useDbQuery } from '../../hooks/useDbQuery';
import { T } from '../../ui/components';
import { space, useTheme } from '../../ui/theme';
import { CurrencyButton, CurrencyPicker } from '../currency/CurrencyPicker';
import { confirmAction } from './shared';

export function GroupCurrencyRow({ group }: { group: Group }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { base, expenseCount, otherCurrencies } = useDbQuery(
    (db) => {
      const live = and(eq(expenses.groupId, group.id), isNull(expenses.deletedAt));
      return {
        base: getBaseCurrency(db),
        expenseCount: db.select({ n: count() }).from(expenses).where(live).get()?.n ?? 0,
        otherCurrencies: db
          .selectDistinct({ c: expenses.currency })
          .from(expenses)
          .where(and(live, ne(expenses.currency, group.defaultCurrency)))
          .all()
          .map((r) => r.c),
      };
    },
    [group.id, group.defaultCurrency],
  );
  const apply = (code: string) => {
    const res = updateGroup(getDb().db, group.id, { defaultCurrency: code });
    setError(res.ok ? null : 'Couldn’t change the currency.');
  };
  const choose = (code: string) => {
    if (code === group.defaultCurrency) return;
    if (expenseCount === 0) return apply(code);
    confirmAction(
      `Switch to ${code}?`,
      `New expenses in “${group.name}” will start in ${currencyInfo(code).name}. The ${expenseCount} existing expense${expenseCount === 1 ? '' : 's'} keep their own currency, and balances stay separate per currency.`,
      'Switch',
      () => apply(code),
    );
  };
  return (
    <View style={{ marginTop: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flex: 1, marginRight: space.sm }}>
          <T>Default currency</T>
          <T variant="small" muted>
            {currencyInfo(group.defaultCurrency).name}
            {group.defaultCurrency !== base ? ` · totals also shown in ${base}` : ''}
          </T>
        </View>
        <CurrencyButton code={group.defaultCurrency} size="small" onPress={() => setOpen(true)} />
      </View>
      {otherCurrencies.length > 0 ? (
        <T variant="small" muted style={{ marginTop: 4 }}>
          Also has expenses in {otherCurrencies.join(', ')}. Each currency settles separately.
        </T>
      ) : null}
      {error ? <T color={t.danger}>{error}</T> : null}
      <CurrencyPicker visible={open} value={group.defaultCurrency} base={base} onClose={() => setOpen(false)} onSelect={choose} />
    </View>
  );
}
