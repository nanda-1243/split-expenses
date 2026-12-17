/**
 * Add / edit income (salary, freelance, refunds…). Same fast path as expenses:
 * amount → what → Save. Optional repeat turns it into a recurring rule; the
 * entry being saved now counts as its first occurrence.
 *
 * Params: id (edit), amount, description, receivedOn, draftId (from the Bills
 * inbox: the draft is marked "added" once the income is saved).
 */
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { getDb } from '../../db/client';
import { listCategories } from '../../db/repo/categories';
import { getSetting } from '../../db/repo/common';
import { markDraftResolved } from '../../db/repo/drafts';
import { deleteIncome, getIncome, saveIncome } from '../../db/repo/incomes';
import { createRecurring, type RecurringFreq } from '../../db/repo/recurring';
import { DEFAULT_INCOME_CATEGORY_ID } from '../../db/seed';
import { formatMoney, minorToDecimalString, parseAmountToMinor } from '../../domain/money';
import { useDbQuery } from '../../hooks/useDbQuery';
import { todayIso, yesterdayIso } from '../../lib/dates';
import { Button, Chip, Field, SectionHeader, Screen, T } from '../../ui/components';
import { confirmAction, notify } from '../../ui/confirm';
import { font, space, useTheme } from '../../ui/theme';

type Repeat = 'never' | Exclude<RecurringFreq, 'daily'>;
const REPEATS: { key: Repeat; label: string }[] = [
  { key: 'never', label: 'Never' },
  { key: 'monthly', label: 'Monthly' },
  { key: 'weekly', label: 'Weekly' },
  { key: 'yearly', label: 'Yearly' },
];

const str = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
const isIsoDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

interface FormState {
  amountText: string;
  description: string;
  source: string;
  notes: string;
  categoryId: string;
  receivedOn: string;
  customDate: boolean;
  repeat: Repeat;
  mode: 'auto' | 'remind';
}

function initialState(p: { id?: string; amount?: string; description?: string; receivedOn?: string }, currency: string): { form: FormState; recurring: boolean; exists: boolean } {
  const today = todayIso();
  if (p.id) {
    const inc = getIncome(getDb().db, p.id);
    if (inc) {
      return {
        exists: true,
        recurring: !!inc.recurringRuleId,
        form: {
          amountText: minorToDecimalString(inc.amountMinor, inc.currency),
          description: inc.description,
          source: inc.source ?? '',
          notes: inc.notes ?? '',
          categoryId: inc.categoryId,
          receivedOn: inc.receivedOn,
          customDate: inc.receivedOn !== today && inc.receivedOn !== yesterdayIso(),
          repeat: 'never',
          mode: 'auto',
        },
      };
    }
  }
  const amountMinor = p.amount ? parseAmountToMinor(p.amount, currency) : null;
  const receivedOn = p.receivedOn && isIsoDate(p.receivedOn) ? p.receivedOn : today;
  return {
    exists: false,
    recurring: false,
    form: {
      amountText: amountMinor ? minorToDecimalString(amountMinor, currency) : '',
      description: p.description ?? '',
      source: '',
      notes: '',
      categoryId: DEFAULT_INCOME_CATEGORY_ID,
      receivedOn,
      customDate: receivedOn !== today && receivedOn !== yesterdayIso(),
      repeat: 'never',
      mode: 'auto',
    },
  };
}

export default function AddIncome() {
  const t = useTheme();
  const params = useLocalSearchParams<{ id?: string; amount?: string; description?: string; receivedOn?: string; draftId?: string }>();
  const id = str(params.id);
  const draftId = str(params.draftId);
  const { categories, currency } = useDbQuery((db) => ({
    categories: listCategories(db, 'income'),
    currency: getSetting(db, 'base_currency') ?? 'INR',
  }));
  const [init] = useState(() =>
    initialState({ id, amount: str(params.amount), description: str(params.description), receivedOn: str(params.receivedOn) }, currency),
  );
  const [s, setS] = useState<FormState>(init.form);
  const set = (patch: Partial<FormState>) => setS((prev) => ({ ...prev, ...patch }));
  const isEdit = !!id && init.exists;

  const amountMinor = parseAmountToMinor(s.amountText, currency) ?? 0;
  const problem =
    amountMinor <= 0 ? 'Enter an amount.'
    : !s.description.trim() ? 'What was it? (e.g. Salary)'
    : !isIsoDate(s.receivedOn) ? 'Date must look like 2026-12-17.'
    : null;
  const today = todayIso();
  const yesterday = yesterdayIso();

  const save = () => {
    if (problem) return;
    const { db } = getDb();
    const base = {
      description: s.description,
      source: s.source,
      notes: s.notes,
      categoryId: s.categoryId,
      amountMinor,
      currency,
    };
    try {
      let recurringRuleId: string | null = isEdit ? (getIncome(db, id!)?.recurringRuleId ?? null) : null;
      if (!isEdit && s.repeat !== 'never') {
        recurringRuleId = createRecurring(db, {
          template: { kind: 'income', income: base },
          mode: s.mode,
          freq: s.repeat,
          startsOn: s.receivedOn,
          firstOccurrenceRecorded: true,
        });
      }
      const savedId = saveIncome(db, { ...base, id: isEdit ? id : undefined, receivedOn: s.receivedOn, recurringRuleId });
      if (draftId) markDraftResolved(db, draftId, 'added', savedId);
    } catch (e) {
      notify('Can’t save', e instanceof Error ? e.message : String(e));
      return;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    router.back();
  };

  const remove = () =>
    confirmAction('Delete income?', 'It will be removed from your money flow. The activity log keeps a copy.', 'Delete', () => {
      deleteIncome(getDb().db, id!);
      router.back();
    });

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen
        options={{
          title: isEdit ? 'Edit income' : 'Add income',
          headerRight: () => (
            <Pressable onPress={save} disabled={!!problem} accessibilityRole="button" accessibilityLabel="Save income">
              <T variant="h3" color={problem ? t.textMuted : t.primary}>
                Save
              </T>
            </Pressable>
          ),
        }}
      />

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginVertical: space.lg }}>
        <T variant="h1" color={t.owed} style={{ flexShrink: 0 }}>
          {currency === 'INR' ? '+₹' : `+${currency} `}
        </T>
        <TextInput
          accessibilityLabel="Income amount"
          value={s.amountText}
          onChangeText={(v) => set({ amountText: v })}
          keyboardType="decimal-pad"
          placeholder="0"
          placeholderTextColor={t.textMuted}
          autoFocus={!isEdit && !s.amountText}
          style={{ fontSize: 44, fontWeight: '700', color: t.text, minWidth: 120, flexShrink: 1, textAlign: 'center', ...font.money }}
        />
      </View>

      <Field
        placeholder="What was it? Salary, refund, freelance…"
        accessibilityLabel="Income description"
        value={s.description}
        onChangeText={(v) => set({ description: v })}
        returnKeyType="done"
        onSubmitEditing={save}
      />
      <Field placeholder="From (optional), e.g. employer or client" accessibilityLabel="Income source" value={s.source} onChangeText={(v) => set({ source: v })} />

      <SectionHeader title="Category" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {categories.map((c) => (
          <Chip key={c.id} label={`${c.icon} ${c.name}`} active={s.categoryId === c.id} onPress={() => set({ categoryId: c.id })} />
        ))}
      </View>

      <SectionHeader title="Received on" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        <Chip label="Today" active={!s.customDate && s.receivedOn === today} onPress={() => set({ receivedOn: today, customDate: false })} />
        <Chip label="Yesterday" active={!s.customDate && s.receivedOn === yesterday} onPress={() => set({ receivedOn: yesterday, customDate: false })} />
        <Chip label="Pick date" active={s.customDate} onPress={() => set({ customDate: true })} />
      </View>
      {s.customDate ? (
        <Field placeholder="YYYY-MM-DD" accessibilityLabel="Income date" value={s.receivedOn} onChangeText={(v) => set({ receivedOn: v.trim() })} autoCapitalize="none" />
      ) : null}

      <Field label="Notes" placeholder="Optional" value={s.notes} onChangeText={(v) => set({ notes: v })} multiline />

      {!isEdit ? (
        <>
          <SectionHeader title="Repeat" />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {REPEATS.map((r) => (
              <Chip key={r.key} label={r.label} active={s.repeat === r.key} onPress={() => set({ repeat: r.key })} />
            ))}
          </View>
          {s.repeat !== 'never' ? (
            <>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                <Chip label="Add automatically" active={s.mode === 'auto'} onPress={() => set({ mode: 'auto' })} />
                <Chip label="Remind me to confirm" active={s.mode === 'remind'} onPress={() => set({ mode: 'remind' })} />
              </View>
              <T variant="small" muted>
                {s.mode === 'auto'
                  ? `Adds ${amountMinor > 0 ? formatMoney(amountMinor, currency) : 'this'} ${s.repeat === 'weekly' ? 'every week' : s.repeat === 'yearly' ? 'every year' : 'every month'} from ${s.receivedOn}. Pause or stop it any time in Bills.`
                  : 'You’ll get a draft in the Bills inbox on each due date to confirm the amount.'}
              </T>
            </>
          ) : null}
        </>
      ) : init.recurring ? (
        <T variant="small" muted style={{ marginTop: space.md }}>
          🔁 Part of a recurring series. Edits here change only this entry; manage the series in Bills.
        </T>
      ) : null}

      <Button title={isEdit ? 'Save changes' : 'Save income'} onPress={save} disabled={!!problem} style={{ marginTop: space.xl }} />
      {problem && (s.amountText || s.description) ? (
        <T variant="small" muted style={{ textAlign: 'center', marginTop: space.sm }}>
          {problem}
        </T>
      ) : null}
      {isEdit ? <Button title="Delete income" variant="ghost" onPress={remove} style={{ marginTop: space.sm }} /> : null}
    </Screen>
  );
}
