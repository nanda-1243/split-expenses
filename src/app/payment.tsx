/**
 * A payment or deposit that was already recorded, opened from the group's list: correct the amount,
 * the day or the time, or delete it. Recording a new one is settle.tsx.
 */
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { getDb } from '../db/client';
import { changeDepositBackToExpense } from '../db/repo/deposits';
import { getExpense } from '../db/repo/expenses';
import { getPerson } from '../db/repo/people';
import { deleteSettlement, getSettlement, updateSettlement } from '../db/repo/settlements';
import type { Settlement } from '../db/schema';
import { currencyPrefix } from '../domain/currencies';
import { formatMoney, minorToDecimalString, parseAmountToMinor } from '../domain/money';
import { LinkedPayments } from '../features/bills/LinkedPayments';
import { WhenPicker } from '../features/expense/WhenPicker';
import { useDbQuery } from '../hooks/useDbQuery';
import { hapticSuccess } from '../lib/haptics';
import { goBack } from '../lib/nav';
import { Avatar, Button, Card, Empty, Labelled, Screen, SectionHeader, T } from '../ui/components';
import { confirmAction } from '../ui/confirm';
import { usePeopleColors } from '../ui/peopleColors';
import { font, space, useTheme } from '../ui/theme';

const METHOD: Record<Settlement['method'], string> = { cash: 'Cash payment', upi: 'UPI payment', bank: 'Bank payment', other: 'Payment' };

export default function Payment() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useDbQuery((db) => getSettlement(db, id), [id]);
  // Someone else may delete it while it's open here.
  if (!s || s.deletedAt)
    return (
      <Screen edges={['bottom']}>
        <Empty emoji="💸" title="This payment is gone" body="It was deleted, so it no longer counts in the balances." action={<Button title="Go back" variant="secondary" onPress={() => goBack()} />} />
      </Screen>
    );
  return <Editor key={s.id} s={s} />;
}

function Editor({ s }: { s: Settlement }) {
  const t = useTheme();
  const colorOf = usePeopleColors();
  const { me, from, to, source } = useDbQuery(
    (db, self) => ({ me: self, from: getPerson(db, s.fromPersonId)!, to: getPerson(db, s.toPersonId)!, source: s.sourceExpenseId ? getExpense(db, s.sourceExpenseId) : undefined }),
    [s.fromPersonId, s.toPersonId, s.sourceExpenseId],
  );
  const [amountText, setAmountText] = useState(minorToDecimalString(s.amountMinor, s.currency));
  const [settledOn, setSettledOn] = useState(s.settledOn);
  const [settledTime, setSettledTime] = useState(s.settledTime || null);
  const amountMinor = parseAmountToMinor(amountText, s.currency) ?? 0;
  const deposit = s.kind === 'deposit';
  const fromName = from.id === me ? 'You' : from.displayName;
  const toName = to.id === me ? 'you' : to.displayName;
  const facts = [deposit ? 'Deposit' : METHOD[s.method], s.note].filter(Boolean).join(' · ');

  const save = () => {
    updateSettlement(getDb().db, s.id, { amountMinor, settledOn, settledTime });
    hapticSuccess();
    goBack();
  };
  const remove = () =>
    confirmAction(deposit ? 'Delete this deposit?' : 'Delete this payment?', 'Balances will be recalculated.', 'Delete', () => {
      deleteSettlement(getDb().db, s.id);
      goBack();
    });
  const changeBack = (expenseId: string, original: number, currency: string) =>
    confirmAction('Change back to an expense?', `It will count as spending again, with the ${formatMoney(original, currency)} it was entered with.`, 'Change back', () => {
      changeDepositBackToExpense(getDb().db, expenseId);
      goBack();
    });

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: deposit ? 'Deposit' : 'Payment' }} />
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.md }}>
          <Avatar name={from.displayName} size={48} color={colorOf(from.id)} />
          <Labelled variant="h2" text="→" />
          <Avatar name={to.displayName} size={48} color={colorOf(to.id)} />
        </View>
        <T variant="h3" style={{ textAlign: 'center', marginTop: space.md }}>
          {deposit ? `${fromName} gave ${toName} a deposit` : `${fromName} paid ${toName}`}
        </T>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: space.md }}>
          <T variant="h1" muted>
            {currencyPrefix(s.currency)}
          </T>
          <TextInput
            accessibilityLabel="Amount"
            value={amountText}
            onChangeText={setAmountText}
            keyboardType="decimal-pad"
            style={{ fontFamily: t.display, fontSize: 52, color: t.text, minWidth: 120, textAlign: 'center', ...font.money }}
          />
        </View>
        <T variant="small" muted style={{ textAlign: 'center' }}>
          {facts}
        </T>
      </Card>

      <LinkedPayments entryId={s.id} />

      <SectionHeader title="Date and time" />
      <WhenPicker date={settledOn} time={settledTime} onDate={setSettledOn} onTime={setSettledTime} />

      <Button title="Save" disabled={amountMinor <= 0} onPress={save} style={{ marginTop: space.lg }} />
      {source ? (
        <Button title="Change back to an expense" variant="ghost" onPress={() => changeBack(source.id, source.amountMinor, source.currency)} style={{ marginTop: space.sm }} />
      ) : (
        <Button title={deposit ? 'Delete deposit' : 'Delete payment'} variant="ghost" onPress={remove} style={{ marginTop: space.sm }} />
      )}
    </Screen>
  );
}
