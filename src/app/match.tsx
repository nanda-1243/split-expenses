/**
 * Pick the entry a bank message is about, when the one that was suggested is wrong or there is none. Lists
 * what I paid (or got) around that day, the likeliest first; a search looks at everything. A bill that was
 * paid in more than one go: take the other payments along, and the list goes by their sum. If it was paying
 * a friend back and isn't in Hisaab yet, it can be recorded as that here too.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { getDb } from '../db/client';
import { friendsToSettleWith, linkDrafts, nearbyPayments, pickList, type HisaabEntry, type SettleWith } from '../db/repo/draftMatch';
import { getDraft } from '../db/repo/drafts';
import { formatMoney } from '../domain/money';
import { draftIds, newExpense, payeeWords, plural, whenWords } from '../features/bills/inboxList';
import { sayLinked } from '../features/bills/notice';
import { useDbQuery } from '../hooks/useDbQuery';
import { prettyDate } from '../lib/dates';
import { hapticSuccess } from '../lib/haptics';
import { goBack } from '../lib/nav';
import { Button, Card, Empty, Field, Row, Screen, SectionHeader, T } from '../ui/components';
import { Icon } from '../ui/Icon';
import { font, space, useTheme } from '../ui/theme';
import { openPart } from '../domain/matchPayment';

/** Friends without an open balance are folded away: most messages aren't about them. */
const FRIENDS = 4;

export default function MatchMessage() {
  const t = useTheme();
  const params = useLocalSearchParams<{ draftId: string }>();
  const asked = draftIds(params.draftId);
  const [along, setAlong] = useState<readonly string[]>([]);
  const [q, setQ] = useState('');
  const [everyone, setEveryone] = useState(false);
  const { list, others, entries, friends } = useDbQuery(
    (db, me) => {
      const drafts = (ids: readonly string[]) => ids.flatMap((id) => getDraft(db, id) ?? []).filter((d) => d.status !== 'added');
      const first = drafts(asked);
      if (!first.length) return { list: [], others: [], entries: [], friends: [] };
      const list = [...first, ...drafts(along)];
      return { list, others: first[0].currency === 'INR' ? nearbyPayments(db, first) : [], entries: pickList(db, me, list, q), friends: friendsToSettleWith(db, me, first[0].direction) };
    },
    [params.draftId, along, q],
  );
  if (!list.length)
    return (
      <Screen edges={['bottom']}>
        <Empty emoji="📭" title="This message is dealt with" body="It’s no longer in your inbox." action={<Button title="Go back" variant="secondary" onPress={() => goBack('/bills')} />} />
      </Screen>
    );

  const [d] = list;
  const ids = list.map((x) => x.id);
  const many = list.length > 1;
  const total = formatMoney(list.reduce((a, x) => a + x.amountMinor, 0), d.currency);
  const credit = d.direction === 'credit';
  const link = (e: HisaabEntry) => {
    const { db, me } = getDb();
    linkDrafts(db, ids.map((draftId) => ({ draftId, entryId: e.id })));
    sayLinked(db, me, ids, e);
    hapticSuccess();
    goBack('/bills');
  };
  const settle = (w: SettleWith) =>
    router.replace({ pathname: '/settle', params: { groupId: w.groupId, from: w.from, to: w.to, amount: String(w.debtMinor), currency: 'INR', draftId: ids.join() } });
  const toggle = (id: string) => setAlong((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]));

  const open = friends.filter((f) => f.debtMinor > 0);
  const shownFriends = everyone ? friends : open.slice(0, FRIENDS);
  return (
    <Screen edges={['bottom']}>
      <Card>
        <T variant="small" muted>
          {many ? plural(list.length, 'payment') : credit ? 'Money in' : 'Payment'} · {prettyDate(d.occurredOn)}
        </T>
        <View style={{ flexDirection: 'row', gap: space.md }}>
          <T variant="h3" style={{ flex: 1 }} numberOfLines={2}>
            {payeeWords(list.find((x) => x.merchant) ?? d)}
          </T>
          <T variant="h3" style={font.money}>
            {total}
          </T>
        </View>
        {many ? <T muted>{list.map((x) => formatMoney(x.amountMinor, x.currency)).join(' + ')}</T> : null}
      </Card>

      {others.length ? (
        <>
          <SectionHeader title="Paid in more than one go?" />
          <T variant="small" muted style={{ marginBottom: space.sm }}>
            Tap the other payments of the same bill, and they count as one.
          </T>
          <Card style={{ paddingVertical: 0 }}>
            {others.map((x) => {
              const on = along.includes(x.id);
              return (
                <Row
                  key={x.id}
                  title={payeeWords(x)}
                  subtitle={`${x.status === 'dismissed' ? 'Dismissed · ' : ''}${whenWords(x)}`}
                  right={
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                      <T variant="h3" style={font.money}>
                        {formatMoney(x.amountMinor, x.currency)}
                      </T>
                      <Icon name={on ? 'check' : 'plus'} size={20} bold color={on ? t.owed : t.primary} />
                    </View>
                  }
                  onPress={() => toggle(x.id)}
                  accessibilityLabel={`${on ? 'Leave out' : 'Take along'} ${payeeWords(x)}, ${formatMoney(x.amountMinor, x.currency)}`}
                />
              );
            })}
          </Card>
        </>
      ) : null}

      <SectionHeader title="Which one is it?" />
      <Field accessibilityLabel="Search what you added" placeholder="Search by name, group or amount" value={q} onChangeText={setQ} autoCorrect={false} />
      {entries.length === 0 ? (
        <T muted>
          {q.trim() ? 'Nothing you added fits that.' : `Nothing you ${credit ? 'got' : 'paid'} was added around that day. Search to look further back.`}
        </T>
      ) : (
        <Card style={{ paddingVertical: 0 }}>
          {entries.map((e) => (
            <Row
              key={e.id}
              title={e.title}
              subtitle={[prettyDate(e.on), e.groupName ?? (e.kind === 'income' ? 'Income' : 'Personal'), e.linkedMinor === undefined ? null : openPart(e) ? `${formatMoney(openPart(e), 'INR')} still open` : 'has a payment already'].filter(Boolean).join(' · ')}
              right={
                <T variant="h3" style={font.money}>
                  {formatMoney(e.shownMinor, e.currency)}
                </T>
              }
              onPress={() => link(e)}
              accessibilityLabel={`Link to ${e.title}, ${formatMoney(e.shownMinor, e.currency)}, ${prettyDate(e.on)}`}
            />
          ))}
        </Card>
      )}
      {credit ? null : (
        <T variant="small" muted style={{ marginTop: space.sm }}>
          Only bills that you paid are listed.
        </T>
      )}
      {many && !credit ? <Button title="Add as one new expense" variant="secondary" onPress={() => router.replace({ pathname: '/expense/new', params: newExpense(list) })} style={{ marginTop: space.md }} /> : null}

      {friends.length > 0 && !q.trim() ? (
        <>
          <SectionHeader title={credit ? 'Was a friend paying you back?' : 'Were you paying a friend back?'} />
          {shownFriends.length ? (
            <Card style={{ paddingVertical: 0 }}>
              {shownFriends.map((f) => (
                <Row
                  key={f.personId}
                  title={f.name}
                  subtitle={`${f.debtMinor ? `${credit ? 'owes you' : 'you owe'} ${formatMoney(f.debtMinor, 'INR')} in ` : ''}${f.groupName}`}
                  right={<T muted>›</T>}
                  onPress={() => settle(f)}
                  accessibilityLabel={`Settle up with ${f.name}`}
                />
              ))}
            </Card>
          ) : null}
          {shownFriends.length < friends.length ? <Button title={open.length ? 'Someone else' : 'Pick a friend'} variant="ghost" onPress={() => setEveryone(true)} style={{ marginTop: space.xs }} /> : null}
        </>
      ) : null}
    </Screen>
  );
}
