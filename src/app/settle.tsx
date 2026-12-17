import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Share, TextInput, View } from 'react-native';
import { getDb } from '../db/client';
import { getPerson } from '../db/repo/people';
import { recordSettlement } from '../db/repo/settlements';
import { formatMoney, minorToDecimalString, parseAmountToMinor } from '../domain/money';
import { buildUpiPayUrl, isValidVpa } from '../domain/upi';
import { useDbQuery } from '../hooks/useDbQuery';
import { uuidv7 } from '../lib/id';
import { Avatar, Button, Card, Screen, T } from '../ui/components';
import { font, space, useTheme } from '../ui/theme';

export default function Settle() {
  const t = useTheme();
  const p = useLocalSearchParams<{ groupId: string; from: string; to: string; amount: string; currency: string }>();
  const [amountText, setAmountText] = useState(minorToDecimalString(Number(p.amount), p.currency));
  const [awaitingUpi, setAwaitingUpi] = useState<string | null>(null); // settlement ref while the user is in the UPI app

  const { me, from, to } = useDbQuery((db, me) => ({ me, from: getPerson(db, p.from)!, to: getPerson(db, p.to)! }), [p.from, p.to]);
  const amountMinor = parseAmountToMinor(amountText, p.currency) ?? 0;
  const fromName = from.id === me ? 'You' : from.displayName;
  const toName = to.id === me ? 'you' : to.displayName;
  const iPay = from.id === me;
  const iReceive = to.id === me;
  const upiPossible = p.currency === 'INR' && amountMinor > 0;

  const record = (method: 'cash' | 'upi', externalRef?: string) => {
    recordSettlement(getDb().db, {
      groupId: p.groupId,
      fromPersonId: from.id,
      toPersonId: to.id,
      amountMinor,
      currency: p.currency,
      method,
      externalRef,
    });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.back();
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
    const url = buildUpiPayUrl({ vpa: to.upiVpa, payeeName: to.displayName, amountMinor, note: 'Hisaab settle-up', transactionRef: ref });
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
    const url = buildUpiPayUrl({ vpa: self.upiVpa, payeeName: self.displayName, amountMinor, note: 'Hisaab settle-up' });
    await Share.share({ message: `Hey ${from.displayName}, settle up ${formatMoney(amountMinor, p.currency)} with one tap: ${url}` });
  };

  return (
    <Screen edges={['bottom']}>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.md }}>
          <Avatar name={from.displayName} size={48} />
          <T variant="h2">→</T>
          <Avatar name={to.displayName} size={48} />
        </View>
        <T variant="h3" style={{ textAlign: 'center', marginTop: space.md }}>
          {fromName} {iPay ? 'pay' : 'pays'} {toName}
        </T>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: space.md }}>
          <T variant="h1" muted>
            {p.currency === 'INR' ? '₹' : p.currency}
          </T>
          <TextInput
            accessibilityLabel="Settlement amount"
            value={amountText}
            onChangeText={setAmountText}
            keyboardType="decimal-pad"
            style={{ fontSize: 40, fontWeight: '700', color: t.text, minWidth: 120, textAlign: 'center', ...font.money }}
          />
        </View>
        {amountMinor > 0 && amountMinor < Number(p.amount) && (
          <T muted style={{ textAlign: 'center' }}>
            Partial payment · {formatMoney(Number(p.amount) - amountMinor, p.currency)} will remain
          </T>
        )}
      </Card>

      {awaitingUpi ? (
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
          {iPay && upiPossible && <Button title={`Pay ${formatMoney(amountMinor, p.currency)} with UPI`} onPress={payWithUpi} />}
          {iReceive && upiPossible && <Button title="Request via UPI link" variant="secondary" onPress={requestViaUpi} />}
          <Button title="Record cash payment" variant={iPay && upiPossible ? 'secondary' : 'primary'} disabled={amountMinor <= 0} onPress={() => record('cash')} />
          <T variant="small" muted style={{ textAlign: 'center', marginTop: space.sm }}>
            UPI payments go directly between bank accounts. No gateway, no fees.
          </T>
        </View>
      )}
    </Screen>
  );
}
