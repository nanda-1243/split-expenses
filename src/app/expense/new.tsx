/**
 * Add / edit expense modal. Fast path (< 10 s): amount → description → Save.
 * Defaults: group = where you came from (or last used), payer = you,
 * split = equal among everyone, category = your rules, else guessed from the
 * description. When = now; pick another day and the time goes, unless you set it yourself.
 *
 * Params: id (edit), groupId, and for prefill from the Bills inbox / deep
 * links: amount, description, merchant, spentOn, categoryId, draftId, repeat.
 * draftId can be several messages, "a,b", when they were one bill.
 * A draft created by a "remind me" recurring bill prefills the full template
 * (payers and split included).
 *
 * People: new expenses list the group's current members. Editing lists the
 * current members PLUS anyone already on the expense who has since left the
 * group, so an old expense never silently drops them.
 */
import { hapticSuccess } from '../../lib/haptics';
import { Stack, useLocalSearchParams } from 'expo-router';
import { ExpenseComments } from '../../features/chat/ExpenseComments';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, TextInput, View } from 'react-native';
import { getDb } from '../../db/client';
import { suggestCategory } from '../../db/queries/merchantLearning';
import { getSetting, setSetting } from '../../db/repo/common';
import { getBaseCurrency } from '../../db/repo/fx';
import { listCategories } from '../../db/repo/categories';
import { draftTime, getDraft, resolveDrafts } from '../../db/repo/drafts';
import { depositPairs, markExpenseAsDeposit } from '../../db/repo/deposits';
import { deleteExpense, editorPeople, getExpense, saveExpense, type ExpenseDraft } from '../../db/repo/expenses';
import { listGroupMembers, listGroups } from '../../db/repo/groups';
import { getPerson } from '../../db/repo/people';
import { createRecurring, parseTemplate, type RecurringFreq } from '../../db/repo/recurring';
import { listRules } from '../../db/repo/rules';
import { DEFAULT_CATEGORY_ID } from '../../db/seed';
import { clockAt } from '../../domain/clock';
import { isIsoDate, nextOccurrence } from '../../domain/recurring';
import { formatMoney, minorToDecimalString, parseAmountToMinor } from '../../domain/money';
import { computeSplits, describeSplitError, validatePayers, type SplitInput, type SplitType } from '../../domain/splits';
import { useDbQuery } from '../../hooks/useDbQuery';
import { prettyDate, todayIso } from '../../lib/dates';
import { draftIds } from '../../features/bills/inboxList';
import { LinkedPayments } from '../../features/bills/LinkedPayments';
import { DiscountBills } from '../../features/group/DiscountBills';
import { discountShares } from '../../domain/discount';
import { confirmAction } from '../../features/group/shared';
import { Button, Card, Chip, Field, SectionHeader, Screen, T } from '../../ui/components';
import { ReceiptPicker } from '../../features/receipts/ReceiptPicker';
import { ConflictBanner } from '../../features/sync/ConflictBanner';
import { CurrencyButton, CurrencyPicker } from '../../features/currency/CurrencyPicker';
import { chooseFx, FxRateNote } from '../../features/currency/FxRateNote';
import { useFxRate } from '../../features/currency/useFxRate';
import { Icon } from '../../ui/Icon';
import { EqualSplit, PayerPicker } from '../../features/expense/PeoplePickers';
import { WhenPicker } from '../../features/expense/WhenPicker';
import { font, space, useTheme } from '../../ui/theme';
import { goBack } from '../../lib/nav';

const SPLIT_LABELS: Record<SplitType, string> = { equal: 'Equal', exact: 'Exact ₹', percent: '%', shares: 'Shares', adjustment: '±' };

type Repeat = 'never' | Exclude<RecurringFreq, 'daily'>;
const REPEATS: { key: Repeat; label: string }[] = [
  { key: 'never', label: 'Never' },
  { key: 'weekly', label: 'Weekly' },
  { key: 'monthly', label: 'Monthly' },
  { key: 'yearly', label: 'Yearly' },
];

type Params = {
  id?: string;
  groupId?: string;
  amount?: string;
  description?: string;
  merchant?: string;
  spentOn?: string;
  categoryId?: string;
  draftId?: string;
  repeat?: string;
  /** '1' opens the editor as "Discount or refund". */
  discount?: string;
};
const str = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;

type Init = {
  groupId: string | null;
  amountText: string;
  description: string;
  categoryId: string;
  spentOn: string;
  spentTime: string | null;
  /** The time is only "now" because nobody chose one: it goes when the day changes. */
  timeIsNow: boolean;
  splitType: SplitType;
  included: Record<string, boolean>;
  values: Record<string, string>;
  payerMode: 'single' | 'multiple';
  payerId: string;
  payerAmounts: Record<string, string>;
  categoryTouched: boolean;
  /**
   * Whether people with no explicit include/exclude are in an equal/± split.
   * true for a fresh expense (everyone); false when prefilled from a saved
   * expense or template, so members who joined later aren't silently added.
   */
  includeOthers: boolean;
  /** Normalized payee (from SMS / templates); kept on edit so "top merchants" survives. */
  merchant: string | null;
  repeat: Repeat;
  repeatMode: 'auto' | 'remind';
  /** Explicit currency; null = the group's default currency (base currency for personal). */
  currency: string | null;
  /** Exchange rate typed by the user (1 unit = this many base units), or null for automatic/saved. */
  fxText: string | null;
  /** fx snapshot already saved on the expense being edited; kept unless the currency or rate changes. */
  keptFxFactor: number | null;
  /** Money that came back, rather than money spent. */
  discount: boolean;
  /** Bills the discount was picked against; while set, the split follows them. */
  offBills: string[];
};

/** Shape shared by a saved expense and a recurring template, for prefilling. */
type Prefill = {
  groupId: string | null;
  amountMinor: number;
  currency: string;
  description: string;
  merchant?: string | null;
  categoryId: string;
  spentOn: string;
  spentTime?: string | null;
  splitType: SplitType;
  payers: { personId: string; amountMinor: number }[];
  /** value = the raw input (bp / shares / minor); amountMinor = the computed share when known. */
  splits: { personId: string; value: number | null | undefined; amountMinor?: number }[];
};

function fromPrefill(raw: Prefill, me: string): Omit<Init, 'repeat' | 'repeatMode' | 'fxText' | 'keptFxFactor'> {
  // Discounts are stored negative; the form always works with positive amounts.
  const abs = Math.abs;
  const e: Prefill = {
    ...raw,
    amountMinor: abs(raw.amountMinor),
    payers: raw.payers.map((p) => ({ ...p, amountMinor: abs(p.amountMinor) })),
    splits: raw.splits.map((s) => ({ ...s, amountMinor: s.amountMinor === undefined ? undefined : abs(s.amountMinor) })),
  };
  const cur = e.currency;
  const values: Record<string, string> = {};
  for (const s of e.splits) {
    const v = s.value;
    values[s.personId] =
      e.splitType === 'percent' ? minorToDecimalString(v ?? 0, 'USD')
      : e.splitType === 'shares' ? String(v ?? 1)
      : e.splitType === 'exact' ? minorToDecimalString(s.amountMinor ?? v ?? 0, cur)
      : e.splitType === 'adjustment' ? (v ? minorToDecimalString(v, cur) : '')
      : '';
  }
  return {
    groupId: e.groupId,
    amountText: minorToDecimalString(e.amountMinor, cur),
    description: e.description,
    categoryId: e.categoryId,
    spentOn: e.spentOn,
    spentTime: e.spentTime ?? null,
    timeIsNow: false,
    splitType: e.splitType,
    included: Object.fromEntries(e.splits.map((s) => [s.personId, true])),
    values,
    payerMode: e.payers.length > 1 ? 'multiple' : 'single',
    payerId: e.payers[0]?.personId ?? me,
    payerAmounts: Object.fromEntries(e.payers.map((p) => [p.personId, minorToDecimalString(p.amountMinor, cur)])),
    categoryTouched: true,
    includeOthers: false,
    merchant: e.merchant ?? null,
    currency: e.currency,
    discount: raw.amountMinor < 0,
    offBills: [],
  };
}

function initialState(p: Params): Init {
  const { db, me } = getDb();
  const repeat = REPEATS.find((r) => r.key === p.repeat)?.key ?? 'never';
  const base = { repeat, repeatMode: 'auto' as const, fxText: null, keptFxFactor: null };
  if (p.id) {
    const e = getExpense(db, p.id);
    if (e) return { ...base, ...fromPrefill({ ...e, splits: e.splits.map((s) => ({ ...s, value: s.inputValue })) }, me), keptFxFactor: e.fxRateToBase };
  }
  const groupIds = new Set(listGroups(db, { includeDirect: true }).map((g) => g.id));
  const [firstDraft] = draftIds(p.draftId);
  const draft = firstDraft ? getDraft(db, firstDraft) : undefined;

  // A "remind me" recurring bill: prefill the whole template (payers, split…).
  let payload: { template?: unknown } | null = null;
  try {
    payload = draft?.payloadJson ? (JSON.parse(draft.payloadJson) as { template?: unknown }) : null;
  } catch {
    payload = null;
  }
  const template = payload?.template ? parseTemplate(JSON.stringify(payload.template)) : null;
  if (draft && template?.kind === 'expense' && (!template.draft.groupId || groupIds.has(template.draft.groupId))) {
    const t = template.draft;
    const init = fromPrefill({ ...t, spentOn: draft.occurredOn, splits: t.splitInputs.map((x) => ({ personId: x.personId, value: x.value })) }, me);
    // New entry = current members only: someone who has left can't stay the single payer.
    const current = new Set(t.groupId ? listGroupMembers(db, t.groupId).map((m) => m.id) : [me]);
    if (!current.has(init.payerId)) init.payerId = me;
    return { ...base, ...init };
  }

  const validCategory = (id: string | undefined) => (id && listCategories(db).some((c) => c.id === id) ? id : undefined);
  const categoryId = validCategory(p.categoryId);
  const amountMinor = p.amount ? parseAmountToMinor(p.amount, 'INR') : null;
  const last = getSetting(db, 'last_group_id');
  const groupParam = p.groupId && groupIds.has(p.groupId) ? p.groupId : undefined;
  const groupId = groupParam ?? (!draft && last && groupIds.has(last) ? last : null);
  // A plain new expense is happening now. One that comes with a date has a time only if its source knows it.
  const spentOn = p.spentOn && isIsoDate(p.spentOn) ? p.spentOn : null;
  return {
    ...base,
    groupId,
    amountText: amountMinor ? p.amount!.replace(/[,\s₹]/g, '') : '',
    description: p.description ?? '',
    categoryId: categoryId ?? DEFAULT_CATEGORY_ID,
    spentOn: spentOn ?? todayIso(),
    spentTime: !spentOn ? clockAt() : draft?.occurredOn === spentOn ? draftTime(draft) : null,
    timeIsNow: !spentOn,
    splitType: 'equal',
    included: {},
    values: {},
    payerMode: 'single',
    payerId: me,
    payerAmounts: {},
    categoryTouched: !!categoryId,
    includeOthers: true,
    merchant: p.merchant ?? (draft?.source !== 'recurring' ? draft?.merchant : null) ?? null,
    currency: null,
    discount: p.discount === '1',
    offBills: [],
  };
}

export default function ExpenseEditor() {
  const t = useTheme();
  const raw = useLocalSearchParams<Params>();
  const params: Params = {
    id: str(raw.id),
    groupId: str(raw.groupId),
    amount: str(raw.amount),
    description: str(raw.description),
    merchant: str(raw.merchant),
    spentOn: str(raw.spentOn),
    categoryId: str(raw.categoryId),
    draftId: str(raw.draftId),
    repeat: str(raw.repeat),
    discount: str(raw.discount),
  };
  const isEdit = !!params.id;
  const fromDrafts = draftIds(params.draftId);
  const [s, setS] = useState<Init>(() => initialState(params));
  const [savedTime] = useState(s.spentTime);
  const [receiptUri, setReceiptUri] = useState<string | null>(() => (params.id ? getExpense(getDb().db, params.id)?.receiptUri ?? null : null));
  const set = (patch: Partial<Init>) => setS((prev) => ({ ...prev, ...patch }));

  const [currencyPickerOpen, setCurrencyPickerOpen] = useState(false);
  const { groups, categories, me, rules, fromRecurringDraft, linkedRuleId, baseCurrency } = useDbQuery(
    (db, me) => {
      const [firstDraft] = draftIds(params.draftId);
      const d = firstDraft ? getDraft(db, firstDraft) : undefined;
      let ruleId: string | undefined;
      try {
        ruleId = d?.source === 'recurring' && d.payloadJson ? (JSON.parse(d.payloadJson) as { ruleId?: string }).ruleId : undefined;
      } catch {
        ruleId = undefined;
      }
      return {
        groups: listGroups(db, { includeDirect: true }),
        baseCurrency: getBaseCurrency(db),
        categories: listCategories(db),
        rules: listRules(db),
        me,
        fromRecurringDraft: d?.source === 'recurring',
        linkedRuleId: ruleId ?? (params.id ? getExpense(db, params.id)?.recurringRuleId ?? null : null),
      };
    },
    [params.draftId, params.id],
  );
  // Editing keeps people already on the expense even if they have since left the group.
  const { members: listed, formerIds } = useDbQuery(
    (db, me) => (s.groupId ? editorPeople(db, s.groupId, params.id) : { members: [getPerson(db, me)!], formerIds: new Set<string>() }),
    [s.groupId, params.id],
  );
  const members = [...listed].sort((a, b) => Number(b.id === me) - Number(a.id === me)); // you first
  const group = groups.find((g) => g.id === s.groupId);
  const currency = s.currency ?? group?.defaultCurrency ?? baseCurrency;
  const fx = useFxRate(currency, baseCurrency, s.spentOn);
  const fxChoice = chooseFx({ from: currency, base: baseCurrency, fx, manualText: s.fxText, keptFactor: s.keptFxFactor });
  const nameOf = (pid: string) =>
    pid === me ? 'You' : `${members.find((m) => m.id === pid)?.displayName ?? '?'}${formerIds.has(pid) ? ' (left group)' : ''}`;
  const fmt = (minor: number) => formatMoney(minor, currency);

  // ---- discount off picked bills: the split follows them -----------------
  const offTotal = useDbQuery((db) => s.offBills.reduce((a, id) => a + (getExpense(db, id)?.amountMinor ?? 0), 0), [s.offBills]);
  const followBills = (bills: string[], amountText: string): Partial<Init> => {
    if (!bills.length) return {};
    const { db } = getDb();
    const shares = discountShares(
      parseAmountToMinor(amountText, currency) ?? 0,
      bills.flatMap((id) => getExpense(db, id) ?? []),
      members.map((m) => m.id),
    );
    return shares ? { splitType: 'exact', values: Object.fromEntries([...shares].map(([id, v]) => [id, minorToDecimalString(v, currency)])) } : {};
  };

  // ---- derive the draft + live validation --------------------------------
  const amountMinor = parseAmountToMinor(s.amountText, currency) ?? 0;
  const isIncluded = (pid: string) => s.included[pid] ?? s.includeOthers; // fresh expense: everyone

  // Validate against every member (so the message can say "₹120 left to assign"),
  // but persist only non-zero rows for exact / percent / shares.
  const allInputs: SplitInput[] = members
    .filter((m) => (s.splitType === 'equal' || s.splitType === 'adjustment' ? isIncluded(m.id) : true))
    .map((m) => {
      const raw = s.values[m.id] ?? '';
      switch (s.splitType) {
        case 'exact':
          return { personId: m.id, value: raw ? parseAmountToMinor(raw, currency) ?? NaN : 0 };
        case 'percent':
          return { personId: m.id, value: raw ? parseAmountToMinor(raw, 'USD') ?? NaN : 0 }; // "33.33" -> 3333 bp
        case 'shares':
          return { personId: m.id, value: raw === '' ? (isIncluded(m.id) ? 1 : 0) : Number(raw) };
        case 'adjustment': {
          const neg = raw.trim().startsWith('-');
          const v = raw.replace(/^[+-]/, '');
          return { personId: m.id, value: v ? (neg ? -1 : 1) * (parseAmountToMinor(v, currency) ?? NaN) : 0 };
        }
        default:
          return { personId: m.id };
      }
    });
  const valueBased = s.splitType === 'exact' || s.splitType === 'percent' || s.splitType === 'shares';
  const splitInputs = valueBased ? allInputs.filter((i) => (i.value ?? 0) !== 0) : allInputs;

  const payers =
    s.payerMode === 'single' || !s.groupId
      ? [{ personId: s.groupId ? s.payerId : me, amountMinor }]
      : members.map((m) => ({ personId: m.id, amountMinor: parseAmountToMinor(s.payerAmounts[m.id] || '0', currency) ?? NaN }));

  const splitResult = amountMinor > 0 ? computeSplits(amountMinor, s.splitType, allInputs) : null;
  const payerResult = amountMinor > 0 ? validatePayers(amountMinor, payers) : null;
  const shareOf = new Map(splitResult?.ok ? splitResult.value.map((x) => [x.personId, x.amountMinor]) : []);

  const problem =
    amountMinor <= 0 ? 'Enter an amount.'
    : !s.description.trim() ? 'Add a description.'
    : payerResult && !payerResult.ok ? describeSplitError(payerResult.error, fmt)
    : splitResult && !splitResult.ok ? describeSplitError(splitResult.error, fmt)
    : s.discount && s.offBills.length > 0 && amountMinor > offTotal ? `That’s more than the bills you picked (${fmt(offTotal)}).`
    : fxChoice.factor === null ? `Enter the ${currency} exchange rate.`
    : null;

  const save = () => {
    const { db } = getDb();
    const draft: ExpenseDraft = {
      id: params.id,
      groupId: s.groupId,
      description: s.description,
      merchant: s.merchant,
      categoryId: s.categoryId,
      currency,
      amountMinor,
      discount: s.discount,
      spentOn: s.spentOn,
      // An edit that leaves the time alone says nothing about it, so a friend's change meanwhile stays.
      ...(isEdit && s.spentTime === savedTime ? {} : { spentTime: s.spentTime }),
      payers,
      splitType: s.groupId ? s.splitType : 'equal',
      splitInputs: s.groupId ? splitInputs : [{ personId: me }],
      // An entry confirmed from a recurring reminder belongs to that rule.
      ...(fromRecurringDraft && linkedRuleId ? { recurringRuleId: linkedRuleId } : {}),
      receiptUri,
      ...(fxChoice.factor !== null ? { fxRateToBase: fxChoice.factor } : {}),
    };
    const res = saveExpense(db, draft);
    if (!res.ok) {
      Alert.alert('Can’t save', 'code' in res.error ? res.error.code : 'Unknown error');
      return;
    }
    if (s.groupId) setSetting(db, 'last_group_id', s.groupId);
    resolveDrafts(db, fromDrafts.map((id) => ({ id, resultId: res.value.id })), 'added');
    if (canRepeat && s.repeat !== 'never') {
      try {
        // Each occurrence snapshots the rate of its own date, so the template carries none.
        const { id: _id, spentOn: _on, spentTime: _at, recurringRuleId: _r, fxRateToBase: _fx, ...template } = draft;
        createRecurring(db, {
          template: { kind: 'expense', draft: template },
          mode: s.repeatMode,
          freq: s.repeat,
          startsOn: s.spentOn,
          firstOccurrenceRecorded: true,
          firstOccurrenceId: res.value.id,
        });
      } catch (e) {
        Alert.alert('Saved, but not repeating', e instanceof Error ? e.message : 'Could not set up the repeat');
      }
    }
    hapticSuccess();
    goBack();
  };

  const remove = () =>
    Alert.alert(s.discount ? 'Delete discount?' : 'Delete expense?', 'Balances will be recalculated. You can find it in the activity log.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          deleteExpense(getDb().db, params.id!);
          goBack();
        },
      },
    ]);

  // Repeat applies to new entries only; an entry from a recurring reminder already has its rule.
  const canRepeat = !isEdit && !fromRecurringDraft && !s.discount;
  // Comments belong to the group the expense is saved in (not an unsaved change in the form).
  const savedGroupId = useDbQuery((db) => (params.id ? (getExpense(db, params.id)?.groupId ?? null) : null), [params.id]);
  // Offered on the saved version only, when one side handed the whole amount to the other.
  const savedDeposit = useDbQuery((db) => {
    const e = params.id ? getExpense(db, params.id) : undefined;
    return e && !e.deletedAt ? { pairs: depositPairs(e), currency: e.currency } : null;
  }, [params.id]);
  const depositLines = savedDeposit?.pairs?.map((p) => `${nameOf(p.from)} gave ${p.to === me ? 'you' : nameOf(p.to)} ${formatMoney(p.amountMinor, savedDeposit.currency)}`);
  const markDeposit = () =>
    confirmAction(
      'Mark as a deposit?',
      `${depositLines!.join('\n')}\n\nIt will stop counting as spending. Who owes whom stays the same, and you can change it back. Unsaved edits here are dropped.`,
      'Mark as deposit',
      () => {
        markExpenseAsDeposit(getDb().db, params.id!);
        hapticSuccess();
        goBack();
      },
    );
  const nextRepeat = s.repeat !== 'never' ? nextOccurrence({ startsOn: s.spentOn, freq: s.repeat }, s.spentOn) : null;

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen
        options={{
          title: `${isEdit ? 'Edit' : 'Add'} ${s.discount ? 'discount' : 'expense'}`,
          headerRight: () => (
            <Pressable onPress={save} disabled={!!problem} accessibilityRole="button" accessibilityLabel="Save expense" accessibilityState={{ disabled: !!problem }} hitSlop={12} style={{ paddingVertical: 6, paddingHorizontal: 4 }}>
              <T variant="h3" color={problem ? t.headerMuted : t.headerText} style={{ opacity: problem ? 0.7 : 1 }}>
                Save
              </T>
            </Pressable>
          ),
        }}
      />

      {isEdit && <ConflictBanner expenseId={params.id!} />}

      {/* Group selector */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: space.md }}>
        <Chip label="👤 Personal" active={!s.groupId} onPress={() => set({ groupId: null, included: {}, includeOthers: true, values: {}, payerAmounts: {}, offBills: [] })} />
        {groups.map((g) => (
          <Chip key={g.id} label={`${g.emoji ?? '👥'} ${g.name}`} active={s.groupId === g.id} onPress={() => set({ groupId: g.id, included: {}, includeOthers: true, values: {}, payerAmounts: {}, payerId: me, offBills: [] })} />
        ))}
      </ScrollView>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' }}>
        <Chip label="Expense" active={!s.discount} onPress={() => set({ discount: false, offBills: [] })} />
        <Chip label="Discount or refund" active={s.discount} onPress={() => set({ discount: true })} />
      </View>

      {/* Amount */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginVertical: space.lg }}>
        <CurrencyButton code={currency} onPress={() => setCurrencyPickerOpen(true)} />
        <TextInput
          accessibilityLabel="Amount"
          value={s.amountText}
          onChangeText={(v) => set({ amountText: v, ...followBills(s.offBills, v) })}
          keyboardType="decimal-pad"
          placeholder="0"
          placeholderTextColor={t.textMuted}
          autoFocus={!isEdit}
          style={{ fontFamily: t.display, fontSize: t.look === 'station' ? 76 : 58, color: t.text, minWidth: 130, maxWidth: 270, paddingVertical: 0, textAlign: 'center', ...font.money }}
        />
      </View>
      <FxRateNote
        from={currency}
        base={baseCurrency}
        amountMinor={amountMinor}
        fx={fx}
        choice={fxChoice}
        manualText={s.fxText}
        onManualText={(text) => set({ fxText: text })}
      />
      <CurrencyPicker
        visible={currencyPickerOpen}
        value={currency}
        base={baseCurrency}
        onClose={() => setCurrencyPickerOpen(false)}
        onSelect={(code) => {
          if (code !== currency) set({ currency: code, fxText: null, keptFxFactor: null, offBills: [] });
        }}
      />

      <Field
        placeholder={s.discount ? 'What was the discount on?' : 'What was it for?'}
        accessibilityLabel="Description"
        value={s.description}
        onChangeText={(v) => {
          // Rule > your usual category for this merchant > keyword guess.
          const guess = s.categoryTouched ? null : suggestCategory(getDb().db, rules, v).categoryId;
          set({ description: v, ...(guess ? { categoryId: guess } : {}) });
        }}
        returnKeyType="done"
      />

      {/* Category */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        {categories.map((c) => (
          <Chip key={c.id} label={`${c.icon} ${c.name}`} active={s.categoryId === c.id} onPress={() => set({ categoryId: c.id, categoryTouched: true })} />
        ))}
      </ScrollView>

      {/* Date and time */}
      <View style={{ marginTop: space.sm }}>
        <WhenPicker
          date={s.spentOn}
          time={s.spentTime}
          onDate={(spentOn) => set({ spentOn, ...(s.timeIsNow ? { spentTime: spentOn === todayIso() ? clockAt() : null } : {}) })}
          onTime={(spentTime) => set({ spentTime, timeIsNow: false })}
        />
      </View>

      {isEdit ? <LinkedPayments entryId={params.id!} /> : null}

      {/* Repeat */}
      {canRepeat ? (
        <View style={{ marginTop: space.xs }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}>
            <T muted style={{ marginRight: space.sm, marginBottom: space.sm }}>
              Repeat
            </T>
            {REPEATS.map((r) => (
              <Chip key={r.key} label={r.label} active={s.repeat === r.key} onPress={() => set({ repeat: r.key })} />
            ))}
          </View>
          {s.repeat !== 'never' && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}>
              <Chip label="Auto-add" active={s.repeatMode === 'auto'} onPress={() => set({ repeatMode: 'auto' })} />
              <Chip label="Remind me" active={s.repeatMode === 'remind'} onPress={() => set({ repeatMode: 'remind' })} />
              {nextRepeat && (
                <T variant="small" muted style={{ marginBottom: space.sm }}>
                  Next: {prettyDate(nextRepeat)}
                  {s.repeatMode === 'remind' ? ' (in Bills inbox)' : ''}
                </T>
              )}
            </View>
          )}
        </View>
      ) : linkedRuleId ? (
        <T variant="small" muted style={{ marginTop: space.xs }}>
          Part of a recurring series: manage it in Bills → Recurring.
        </T>
      ) : null}

      {s.groupId && s.discount && (
        <DiscountBills
          groupId={s.groupId}
          currency={currency}
          selected={s.offBills}
          onChange={(bills) => {
            const ids = bills.map((b) => b.id);
            // Name and file it like the bills it came off, unless the user already chose.
            const auto = (list: string[]) => (list.length ? `Discount: ${list.join(', ')}` : '');
            const names = (list: string[]) => list.map((id) => getExpense(getDb().db, id)?.description ?? '').filter(Boolean);
            const untouched = !s.description.trim() || s.description === auto(names(s.offBills));
            const biggest = [...bills].sort((a, b) => b.amountMinor - a.amountMinor)[0];
            set({
              offBills: ids,
              ...followBills(ids, s.amountText),
              ...(ids.length ? {} : { splitType: 'equal' as const, values: {} }),
              ...(untouched ? { description: auto(names(ids)) } : {}),
              ...(biggest && !s.categoryTouched ? { categoryId: getExpense(getDb().db, biggest.id)?.categoryId ?? s.categoryId } : {}),
            });
          }}
        />
      )}

      {s.groupId && (
        <>
          {/* Paid by */}
          <SectionHeader
            title={s.discount ? 'Who got the money back?' : 'Paid by'}
            right={
              <Pressable onPress={() => set({ payerMode: s.payerMode === 'single' ? 'multiple' : 'single' })}>
                <T color={t.primary}>{s.payerMode === 'single' ? 'Multiple people' : 'Single payer'}</T>
              </Pressable>
            }
          />
          {s.payerMode === 'single' ? (
            <PayerPicker people={members.map((m) => ({ id: m.id, name: nameOf(m.id) }))} value={s.payerId} onChange={(id) => set({ payerId: id })} />
          ) : (
            members.map((m) => (
              <PersonAmountRow
                key={m.id}
                name={nameOf(m.id)}
                value={s.payerAmounts[m.id] ?? ''}
                placeholder="0"
                onChange={(v) => set({ payerAmounts: { ...s.payerAmounts, [m.id]: v } })}
              />
            ))
          )}

          {/* Split */}
          <SectionHeader title={s.discount ? 'Share the discount' : 'Split'} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {(Object.keys(SPLIT_LABELS) as SplitType[]).map((st) => (
              <Chip key={st} label={SPLIT_LABELS[st]} active={s.splitType === st} onPress={() => set({ splitType: st, values: {}, offBills: [] })} />
            ))}
          </View>

          {s.splitType === 'equal' ? (
            <EqualSplit
              people={members.map((m) => ({ id: m.id, name: nameOf(m.id) }))}
              included={isIncluded}
              shareText={(id) => (shareOf.get(id) !== undefined ? fmt(shareOf.get(id)!).replace(/\.00$/, '') : '–')}
              onToggle={(id) => set({ included: { ...s.included, [id]: !isIncluded(id) } })}
            />
          ) : members.map((m) => {
            const share = shareOf.get(m.id);
            const toggle = s.splitType === 'adjustment';
            return (
              <View key={m.id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: space.sm, gap: space.md }}>
                {toggle ? (
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: isIncluded(m.id) }}
                    accessibilityLabel={nameOf(m.id)}
                    onPress={() => set({ included: { ...s.included, [m.id]: !isIncluded(m.id) } })}
                    style={{ width: 26, height: 26, borderRadius: 6, borderWidth: 2, borderColor: t.primary, backgroundColor: isIncluded(m.id) ? t.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}
                  >
                    {isIncluded(m.id) && <Icon name="check" size={18} bold color={t.primaryText} />}
                  </Pressable>
                ) : null}
                <T style={{ flex: 1 }}>{nameOf(m.id)}</T>
                <TextInput
                  accessibilityLabel={`${SPLIT_LABELS[s.splitType]} for ${nameOf(m.id)}`}
                  value={s.values[m.id] ?? ''}
                  onChangeText={(v) => set({ values: { ...s.values, [m.id]: v }, offBills: [] })}
                  placeholder={{ exact: '0.00', percent: '0 %', shares: '1', adjustment: '+0', equal: '' }[s.splitType]}
                  placeholderTextColor={t.textMuted}
                  keyboardType={s.splitType === 'adjustment' ? 'numbers-and-punctuation' : 'decimal-pad'}
                  style={{ width: 90, borderWidth: 1, borderColor: t.inputBorder, borderRadius: t.radius.sm, padding: 8, color: t.text, fontFamily: t.face.semibold, fontSize: 16, textAlign: 'right' }}
                />
                <T muted style={{ width: 90, textAlign: 'right', ...font.money }}>
                  {share !== undefined ? fmt(share) : '–'}
                </T>
              </View>
            );
          })}
        </>
      )}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: space.md }}>
        {problem ? null : <Icon name="check" size={19} bold color={t.owed} />}
        <T color={problem ? t.owe : t.owed} style={{ flex: 1 }}>
          {problem ??
            (s.groupId
              ? `${s.splitType === 'equal' && splitResult?.ok ? `${s.discount ? 'Shared' : 'Split'} equally · ${fmt(splitResult.value[0]?.amountMinor ?? 0)}/person` : s.offBills.length ? 'Shared the way those bills were' : 'Split adds up'}`
              : s.discount ? 'Personal refund: lowers your spending in Insights' : 'Personal expense: only you, counted in your insights')}
        </T>
      </View>

      <ReceiptPicker value={receiptUri} onChange={setReceiptUri} expenseId={params.id} />

      <Button title={isEdit ? 'Save changes' : 'Save'} onPress={save} disabled={!!problem} style={{ marginTop: space.lg }} />
      {depositLines && !s.discount && (
        <Card style={{ marginTop: space.lg }}>
          <T variant="h3">Was this a deposit?</T>
          <T variant="small" muted style={{ marginVertical: space.sm }}>
            {depositLines.join('. ')}. If that was money handed over and not something bought, mark it as a deposit so it isn’t counted as spending.
          </T>
          <Button title="This was a deposit" variant="secondary" onPress={markDeposit} />
        </Card>
      )}
      {isEdit && <Button title={s.discount ? 'Delete discount' : 'Delete expense'} variant="ghost" onPress={remove} style={{ marginTop: space.sm }} />}
      {isEdit && savedGroupId ? <ExpenseComments expenseId={params.id!} groupId={savedGroupId} /> : null}
    </Screen>
  );
}

function PersonAmountRow({ name, value, onChange, placeholder }: { name: string; value: string; onChange: (v: string) => void; placeholder: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: space.xs, gap: space.md }}>
      <T style={{ flex: 1 }}>{name}</T>
      <TextInput
        accessibilityLabel={`Paid by ${name}`}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={t.textMuted}
        keyboardType="decimal-pad"
        style={{ width: 120, borderWidth: 1, borderColor: t.inputBorder, borderRadius: t.radius.sm, padding: 8, color: t.text, fontFamily: t.face.semibold, fontSize: 16, textAlign: 'right' }}
      />
    </View>
  );
}
