/**
 * Budgets: monthly limits on my true spending (my share of everything), overall or per category,
 * in the base currency. Free and unlimited. Progress is this month's; add / edit / remove here.
 */
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { getDb } from '../db/client';
import { budgetProgress } from '../db/queries/budgets';
import { deleteBudget, listBudgets, saveBudget, type BudgetError } from '../db/repo/budgets';
import { listCategories } from '../db/repo/categories';
import { getBaseCurrency } from '../db/repo/fx';
import { currencyPrefix } from '../domain/currencies';
import { formatMoney, minorToDecimalString, parseAmountToMinor } from '../domain/money';
import { BudgetBar } from '../features/budgets/BudgetBar';
import { useDbQuery } from '../hooks/useDbQuery';
import { format, parseISO } from 'date-fns';
import { todayIso } from '../lib/dates';
import { Button, Card, Chip, Empty, Field, Screen, SectionHeader, T } from '../ui/components';
import { confirmAction } from '../ui/confirm';
import { space, useTheme } from '../ui/theme';

const ERRORS: Record<BudgetError['code'], string> = {
  INVALID_AMOUNT: 'Enter an amount above zero.',
  DUPLICATE: 'That one already has a budget. Edit it instead.',
  NOT_FOUND: 'This budget was removed.',
  UNKNOWN_CATEGORY: 'Pick a spending category.',
};

type Form = { id?: string; categoryId: string | null; amountText: string };

export default function Budgets() {
  const t = useTheme();
  const today = todayIso();
  const month = today.slice(0, 7);
  const { base, progress, budgets, categories } = useDbQuery(
    (db, me) => ({
      base: getBaseCurrency(db),
      progress: budgetProgress(db, me, month, today),
      budgets: listBudgets(db),
      categories: listCategories(db, 'expense'),
    }),
    [month, today],
  );
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const taken = new Set(budgets.filter((b) => b.id !== form?.id).map((b) => b.categoryId ?? '__all'));

  const startNew = () => {
    setError(null);
    const firstFree = !taken.has('__all') ? null : categories.find((c) => !taken.has(c.id))?.id ?? null;
    setForm({ categoryId: firstFree, amountText: '' });
  };
  const save = () => {
    if (!form) return;
    const amountMinor = parseAmountToMinor(form.amountText, base);
    if (amountMinor === null || amountMinor <= 0) return setError(ERRORS.INVALID_AMOUNT);
    const res = saveBudget(getDb().db, { id: form.id, categoryId: form.categoryId, amountMinor });
    if (!res.ok) return setError(ERRORS[res.error.code]);
    setError(null);
    setForm(null);
  };
  const remove = (id: string, label: string) =>
    confirmAction('Remove budget?', `Stop tracking a monthly limit for ${label}. Your expenses aren’t affected.`, 'Remove', () => {
      deleteBudget(getDb().db, id);
      if (form?.id === id) setForm(null);
    });

  const progressById = new Map(progress.map((p) => [p.budget.id, p]));
  const labelOf = (categoryId: string | null) =>
    categoryId ? categories.find((c) => c.id === categoryId)?.name ?? budgets.find((b) => b.categoryId === categoryId)?.categoryName ?? 'category' : 'all spending';

  return (
    <Screen edges={['bottom']}>
      <T muted style={{ marginBottom: space.sm }}>
        Limits apply to your share only: a ₹1,000 dinner split four ways uses ₹250. Amounts in other currencies count at the rate saved with each expense.
      </T>

      {budgets.length === 0 && !form ? (
        <Empty
          emoji="🎯"
          title="No budgets yet"
          body="Set a monthly limit for all your spending, or for a category like Food or Shopping."
          action={<Button title="Set a budget" onPress={startNew} />}
        />
      ) : null}

      {budgets.length > 0 ? <SectionHeader title={`This month · ${format(parseISO(`${month}-01`), 'MMMM yyyy')}`} /> : null}
      {budgets.map((b) => {
        const p = progressById.get(b.id);
        const label = labelOf(b.categoryId);
        return (
          <Card key={b.id} style={{ marginBottom: space.sm }}>
            {p ? (
              <BudgetBar p={p} isCurrentMonth />
            ) : (
              <T>
                {b.categoryId ? `${b.categoryIcon ?? '•'} ${b.categoryName}` : '🧮 All spending'} · {formatMoney(b.amountMinor, b.currency)} from {b.startsOn}
              </T>
            )}
            <View style={{ flexDirection: 'row', gap: space.md, marginTop: space.xs }}>
              <Button
                title="Edit"
                variant="ghost"
                accessibilityLabel={`Edit budget for ${label}`}
                onPress={() => {
                  setError(null);
                  setForm({ id: b.id, categoryId: b.categoryId, amountText: minorToDecimalString(b.amountMinor, b.currency) });
                }}
              />
              <Button title="Remove" variant="ghost" accessibilityLabel={`Remove budget for ${label}`} onPress={() => remove(b.id, label)} />
            </View>
          </Card>
        );
      })}

      {form ? (
        <Card style={{ marginTop: space.md }}>
          <T variant="h3" style={{ marginBottom: space.sm }}>
            {form.id ? 'Edit budget' : 'New monthly budget'}
          </T>
          <T variant="small" muted style={{ marginBottom: space.xs }}>
            For
          </T>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: space.sm }}>
            {!taken.has('__all') ? <Chip label="🧮 All spending" active={form.categoryId === null} onPress={() => setForm({ ...form, categoryId: null })} /> : null}
            {categories
              .filter((c) => !taken.has(c.id))
              .map((c) => (
                <Chip key={c.id} label={`${c.icon} ${c.name}`} active={form.categoryId === c.id} onPress={() => setForm({ ...form, categoryId: c.id })} />
              ))}
          </ScrollView>
          <Field
            label={`Monthly limit (${currencyPrefix(base)})`}
            accessibilityLabel="Monthly budget amount"
            placeholder="e.g. 15000"
            keyboardType="decimal-pad"
            value={form.amountText}
            onChangeText={(v) => setForm({ ...form, amountText: v })}
            onSubmitEditing={save}
          />
          {error ? (
            <T color={t.danger} style={{ marginBottom: space.sm }}>
              {error}
            </T>
          ) : null}
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button title={form.id ? 'Save budget' : 'Add budget'} onPress={save} style={{ flex: 1 }} />
            <Button
              title="Cancel"
              variant="secondary"
              onPress={() => {
                setForm(null);
                setError(null);
              }}
              style={{ flex: 1 }}
            />
          </View>
        </Card>
      ) : budgets.length > 0 && taken.size < categories.length + 1 ? (
        <Button title="+ Add a budget" variant="secondary" onPress={startNew} style={{ marginTop: space.md }} />
      ) : null}
    </Screen>
  );
}
