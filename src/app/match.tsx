/**
 * Pick the entry a bank message is about, when the one that was suggested is wrong or there is none. Lists
 * what I paid (or got) around that day, the likeliest first; a search looks at everything. If it was paying
 * a friend back and isn't in Hisaab yet, it can be recorded as that here too.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { getDb } from '../db/client';
import { friendsToSettleWith, linkDrafts, pickList, type HisaabEntry, type SettleWith } from '../db/repo/draftMatch';
import { getDraft } from '../db/repo/drafts';
import { formatMoney } from '../domain/money';
import { say } from '../features/bills/notice';
import { useDbQuery } from '../hooks/useDbQuery';
import { prettyDate } from '../lib/dates';
import { hapticSuccess } from '../lib/haptics';
import { goBack } from '../lib/nav';
import { Button, Card, Empty, Field, Row, Screen, SectionHeader, T } from '../ui/components';
import { font, space } from '../ui/theme';

/** Friends without an open balance are folded away: most messages aren't about them. */
const FRIENDS = 4;

export default function MatchMessage() {
  const { draftId } = useLocalSearchParams<{ draftId: string }>();
  const [q, setQ] = useState('');
  const [everyone, setEveryone] = useState(false);
  const { d, entries, friends } = useDbQuery(
    (db, me) => {
      const draft = getDraft(db, draftId);
      return { d: draft, entries: draft ? pickList(db, me, draft, q) : [], friends: draft ? friendsToSettleWith(db, me, draft.direction) : [] };
    },
    [draftId, q],
  );
  if (!d || d.status !== 'pending')
    return (
      <Screen edges={['bottom']}>
        <Empty emoji="📭" title="This message is dealt with" body="It’s no longer in your inbox." action={<Button title="Go back" variant="secondary" onPress={() => goBack('/bills')} />} />
      </Screen>
    );

  const credit = d.direction === 'credit';
  const link = (e: HisaabEntry) => {
    linkDrafts(getDb().db, [{ draftId: d.id, entryId: e.id }]);
    say({ text: `Linked to ${e.title}`, undo: [d.id] });
    hapticSuccess();
    goBack('/bills');
  };
  const settle = (w: SettleWith) =>
    router.replace({ pathname: '/settle', params: { groupId: w.groupId, from: w.from, to: w.to, amount: String(w.debtMinor), currency: 'INR', draftId: d.id } });

  const open = friends.filter((f) => f.debtMinor > 0);
  const shownFriends = everyone ? friends : open.slice(0, FRIENDS);
  return (
    <Screen edges={['bottom']}>
      <Card>
        <T variant="small" muted>
          {credit ? 'Money in' : 'Payment'} · {prettyDate(d.occurredOn)}
        </T>
        <View style={{ flexDirection: 'row', gap: space.md }}>
          <T variant="h3" style={{ flex: 1 }} numberOfLines={2}>
            {d.merchant ?? (credit ? 'Money received' : 'Payment')}
          </T>
          <T variant="h3" style={font.money}>
            {formatMoney(d.amountMinor, d.currency)}
          </T>
        </View>
      </Card>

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
              subtitle={[prettyDate(e.on), e.groupName ?? (e.kind === 'income' ? 'Income' : 'Personal'), e.linked ? 'has a message already' : null].filter(Boolean).join(' · ')}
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
