/**
 * The bank messages behind one entry: which payments are linked to it, what they don't cover yet, and
 * others of about that day that could belong to it. Taking one off puts it back in the Bills inbox.
 */
import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { getDb } from '../db/client';
import { billPayments, linkDrafts, sayWhole } from '../db/repo/draftMatch';
import { restoreDrafts } from '../db/repo/drafts';
import type { Draft } from '../db/schema';
import { formatMoney } from '../domain/money';
import { coveredWords, payeeWords, sourceWords, whenWords } from '../features/bills/inboxList';
import { useDbQuery } from '../hooks/useDbQuery';
import { prettyDate } from '../lib/dates';
import { goBack } from '../lib/nav';
import { Button, Card, Empty, Row, Screen, SectionHeader, T } from '../ui/components';
import { font, space } from '../ui/theme';

export default function BillPaymentsPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const b = useDbQuery((db, me) => billPayments(db, me, id), [id]);
  if (!b)
    return (
      <Screen edges={['bottom']}>
        <Empty emoji="🧾" title="This one is gone" body="It was deleted, or someone else paid it." action={<Button title="Go back" variant="secondary" onPress={() => goBack('/bills')} />} />
      </Screen>
    );

  const { entry, payments, openMinor, whole, more } = b;
  const { db } = getDb();
  const amount = (d: Draft) => formatMoney(d.amountMinor, d.currency);
  const money = (d: Draft) => (
    <T variant="h3" style={font.money}>
      {amount(d)}
    </T>
  );

  return (
    <Screen edges={['bottom']}>
      <Card>
        <T variant="small" muted>
          {[entry.groupName ?? (entry.kind === 'income' ? 'Income' : 'Personal'), prettyDate(entry.on)].join(' · ')}
        </T>
        <View style={{ flexDirection: 'row', gap: space.md }}>
          <T variant="h3" style={{ flex: 1 }} numberOfLines={2}>
            {entry.title}
          </T>
          <T variant="h3" style={font.money}>
            {formatMoney(entry.shownMinor, entry.currency)}
          </T>
        </View>
        {payments.length ? <T style={{ marginTop: space.sm }}>{coveredWords(b)}</T> : null}
      </Card>

      <SectionHeader title="Linked to it" />
      {payments.length === 0 ? (
        <T muted>No bank payment is linked to it.</T>
      ) : (
        <Card style={{ paddingVertical: 0 }}>
          {payments.map((d) => (
            <Row
              key={d.id}
              title={payeeWords(d)}
              subtitle={`${whenWords(d)} · ${sourceWords(d)}`}
              right={
                <View style={{ alignItems: 'flex-end' }}>
                  {money(d)}
                  <Button title="Unlink" variant="ghost" onPress={() => restoreDrafts(db, [d.id])} style={{ paddingVertical: 4, paddingHorizontal: 0 }} accessibilityLabel={`Unlink ${payeeWords(d)}, ${amount(d)}`} />
                </View>
              }
            />
          ))}
        </Card>
      )}

      {more.length ? (
        <>
          <SectionHeader title="Add another payment" />
          <T variant="small" muted style={{ marginBottom: space.sm }}>
            From about the same day. Tap one to link it too.
          </T>
          <Card style={{ paddingVertical: 0 }}>
            {more.map((d) => (
              <Row
                key={d.id}
                title={payeeWords(d)}
                subtitle={`${d.status === 'dismissed' ? 'Dismissed · ' : ''}${whenWords(d)} · ${sourceWords(d)}`}
                right={money(d)}
                onPress={() => linkDrafts(db, [{ draftId: d.id, entryId: entry.id }])}
                accessibilityLabel={`Add ${payeeWords(d)}, ${amount(d)}`}
              />
            ))}
          </Card>
        </>
      ) : null}

      {openMinor > 0 ? (
        <View style={{ marginTop: space.lg, gap: space.sm }}>
          {more.some((d) => d.amountMinor === openMinor) ? null : (
            <T variant="small" muted>
              No payment of {formatMoney(openMinor, 'INR')} is waiting. Some banks send no text for small ones, so it may never come in. The bill is right either way.
            </T>
          )}
          <Button title="That’s all of it" variant="secondary" onPress={() => sayWhole(db, entry.id, true)} />
        </View>
      ) : null}
      {whole ? (
        <View style={{ marginTop: space.md }}>
          <T muted>You said that’s all of it.</T>
          <Button title="Look for the rest again" variant="ghost" onPress={() => sayWhole(db, entry.id, false)} />
        </View>
      ) : null}
    </Screen>
  );
}
