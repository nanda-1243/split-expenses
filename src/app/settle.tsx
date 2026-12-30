/**
 * Record a payment between two people. Opened from a bank message (draftId), the amount, day and time come
 * from the message, and saving also takes it off the Bills inbox.
 */
import { hapticSuccess } from '../lib/haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Share, TextInput, View } from 'react-native';
import { getDb } from '../db/client';
import { settleFromDraft } from '../db/repo/draftMatch';
import { draftTime, getDraft } from '../db/repo/drafts';
import { getPerson } from '../db/repo/people';
import { getBaseCurrency } from '../db/repo/fx';
import { recordSettlement } from '../db/repo/settlements';
import { currencyPrefix } from '../domain/currencies';
import { convertMinor, formatRate } from '../domain/fx';
import { chooseFx, FxRateNote } from '../features/currency/FxRateNote';
import { useFxRate } from '../features/currency/useFxRate';
import { formatClock } from '../domain/clock';
import { prettyDate, todayIso } from '../lib/dates';
import { formatMoney, minorToDecimalString, parseAmountToMinor } from '../domain/money';
import { buildUpiPayUrl, isValidVpa } from '../domain/upi';
import { useDbQuery } from '../hooks/useDbQuery';
import { uuidv7 } from '../lib/id';
import { Avatar, Button, Card, Labelled, Screen, T } from '../ui/components';
import { usePeopleColors } from '../ui/peopleColors';
import { font, space, useTheme } from '../ui/theme';
import { goBack } from '../lib/nav';

export default function Settle() {
  const t = useTheme();
  const colorOf = usePeopleColors();
  const p = useLocalSearchParams<{ groupId: string; from: string; to: string; amount: string; currency: string; draftId?: string }>();
  const [message] = useState(() => {
    const d = p.draftId ? getDraft(getDb().db, p.draftId) : undefined;
    return d?.status === 'pending' ? d : undefined;
  });
  const [amountText, setAmountText] = useState(minorToDecimalString(message?.amountMinor ?? Number(p.amount), p.currency));
  const [awaitingUpi, setAwaitingUpi] = useState<string | null>(null); // settlement ref while the user is in the UPI app

  const [fxText, setFxText] = useState<string | null>(null);
  const { me, from, to, base } = useDbQuery((db, me) => ({ me, from: getPerson(db, p.from)!, to: getPerson(db, p.to)!, base: getBaseCurrency(db) }), [p.from, p.to]);
  const amountMinor = parseAmountToMinor(amountText, p.currency) ?? 0;
  // Foreign-currency debts: the settlement is recorded in the debt's currency (so it clears the
  // balance exactly) with today's rate snapshotted; the INR equivalent is what moves over UPI.
  const foreign = p.currency !== base;
  const fx = useFxRate(p.currency, base, todayIso());
  const fxChoice = chooseFx({ from: p.currency, base, fx, manualText: fxText, keptFactor: null });
  const baseAmount = fxChoice.factor !== null ? convertMinor(amountMinor, fxChoice.factor) : null;
  const payInInr = foreign && base === 'INR' && baseAmount !== null && baseAmount > 0;
  const upiAmount = p.currency === 'INR' ? amountMinor : payInInr ? baseAmount! : 0;
  const rateNote = payInInr && fxChoice.rateMajor ? ` (1 ${p.currency} = ₹${formatRate(fxChoice.rateMajor)})` : '';
  const fromName = from.id === me ? 'You' : from.displayName;
  const toName = to.id === me ? 'you' : to.displayName;
  const iPay = from.id === me;
  const iReceive = to.id === me;
  const upiPossible = amountMinor > 0 && upiAmount > 0;

  const record = (method: 'cash' | 'upi', externalRef?: string) => {
    recordSettlement(getDb().db, {
      groupId: p.groupId,
      fromPersonId: from.id,
      toPersonId: to.id,
      amountMinor,
      currency: p.currency,
      method,
      externalRef,
      ...(fxChoice.factor !== null ? { fxRateToBase: fxChoice.factor } : {}),
      ...(method === 'upi' && payInInr ? { note: `Paid ${formatMoney(upiAmount, 'INR')}${rateNote}` } : {}),
    });
    hapticSuccess();
    goBack();
  };

  const recordMessage = (draftId: string) => {
    settleFromDraft(getDb().db, draftId, { groupId: p.groupId, from: from.id, to: to.id, amountMinor });
    hapticSuccess();
    goBack();
  };

  const payWithUpi = async () => {
    if (!to.upiVpa || !isValidVpa(to.upiVpa)) {
      Alert.alert('No UPI ID yet', `Add ${to.displayName}’s UPI ID to pay in one tap.`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Add UPI ID', onPress: () => router.push(`/person/${to.id}`) },
      ]);
      return;
    }
    const ref = uuidv7().replace(/-/g, '').slice(0, 20);
    const url = buildUpiPayUrl({ vpa: to.upiVpa, payeeName: to.displayName, amountMinor: upiAmount, note: 'Hisaab settle-up', transactionRef: ref });
    try {
      await Linking.openURL(url);
      setAwaitingUpi(ref);
    } catch {
      Alert.alert('No UPI app found', 'Install GPay, PhonePe, Paytm or BHIM, or record the payment manually.');
    }
  };

  const requestViaUpi = async () => {
    const self = getPerson(getDb().db, me);
    if (!self?.upiVpa) {
      Alert.alert('Add your UPI ID', 'Set your UPI ID in the You tab so friends can pay you in one tap.');
      return;
    }
    const url = buildUpiPayUrl({ vpa: self.upiVpa, payeeName: self.displayName, amountMinor: upiAmount, note: 'Hisaab settle-up' });
    const what = payInInr ? `${formatMoney(amountMinor, p.currency)} (${formatMoney(upiAmount, 'INR')}${rateNote})` : formatMoney(amountMinor, p.currency);
    await Share.share({ message: `Hey ${from.displayName}, settle up ${what} with one tap: ${url}` });
  };

  return (
    <Screen edges={['bottom']}>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.md }}>
          <Avatar name={from.displayName} size={48} color={colorOf(from.id)} />
          <Labelled variant="h2" text="→" />
          <Avatar name={to.displayName} size={48} color={colorOf(to.id)} />
        </View>
        <T variant="h3" style={{ textAlign: 'center', marginTop: space.md }}>
          {fromName} {iPay ? 'pay' : 'pays'} {toName}
        </T>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: space.md }}>
          <T variant="h1" muted>
            {currencyPrefix(p.currency)}
          </T>
          <TextInput
            accessibilityLabel="Settlement amount"
            value={amountText}
            onChangeText={setAmountText}
            keyboardType="decimal-pad"
            style={{ fontFamily: t.display, fontSize: 52, color: t.text, minWidth: 120, textAlign: 'center', ...font.money }}
          />
        </View>
        {foreign ? (
          <View style={{ marginTop: space.md }}>
            <FxRateNote from={p.currency} base={base} amountMinor={amountMinor} fx={fx} choice={fxChoice} manualText={fxText} onManualText={setFxText} />
          </View>
        ) : null}
        {amountMinor > 0 && amountMinor < Number(p.amount) && (
          <T muted style={{ textAlign: 'center' }}>
            Partial payment · {formatMoney(Number(p.amount) - amountMinor, p.currency)} will remain
          </T>
        )}
      </Card>

      {message ? (
        <View style={{ marginTop: space.lg, gap: space.sm }}>
          <Button title="Record this payment" disabled={amountMinor <= 0} onPress={() => recordMessage(message.id)} />
          <T variant="small" muted style={{ textAlign: 'center', marginTop: space.sm }}>
            {[prettyDate(message.occurredOn), draftTime(message) ? formatClock(draftTime(message)!) : null].filter(Boolean).join(', ')}, from your bank message. No money moves now.
          </T>
        </View>
      ) : awaitingUpi ? (
        <Card style={{ marginTop: space.lg }}>
          <T variant="h3">Did the UPI payment go through?</T>
          <T muted style={{ marginVertical: space.sm }}>
            UPI apps don’t always report back, so we ask instead of guessing.
          </T>
          <Button title="Yes, record it" onPress={() => record('upi', awaitingUpi)} />
          <Button title="No, it failed" variant="ghost" onPress={() => setAwaitingUpi(null)} style={{ marginTop: space.sm }} />
        </Card>
      ) : (
        <View style={{ marginTop: space.lg, gap: space.sm }}>
          {iPay && upiPossible && <Button title={`Pay ${formatMoney(upiAmount, 'INR')} with UPI`} onPress={payWithUpi} />}
          {iReceive && upiPossible && <Button title="Request via UPI link" variant="secondary" onPress={requestViaUpi} />}
          <Button title="Record cash payment" variant={iPay && upiPossible ? 'secondary' : 'primary'} disabled={amountMinor <= 0} onPress={() => record('cash')} />
          <T variant="small" muted style={{ textAlign: 'center', marginTop: space.sm }}>
            {payInInr
              ? `Settles ${formatMoney(amountMinor, p.currency)} of the ${p.currency} balance. UPI moves the rupee amount at the rate shown, bank to bank, no fees.`
              : 'UPI payments go directly between bank accounts. No gateway, no fees.'}
          </T>
        </View>
      )}
    </Screen>
  );
}
