/**
 * Review screen for text shared to Hisaab from another app (order email, bank SMS, receipt).
 * The draft is already in the Bills inbox; from here: add it now, keep it for later, or discard.
 */
import { eq } from 'drizzle-orm';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { dismissDraft, getDraft } from '../db/repo/drafts';
import { categories } from '../db/schema';
import { getDb } from '../db/client';
import { formatMoney, minorToDecimalString } from '../domain/money';
import { getLastShare } from '../features/share/lastShare';
import type { ShareStatus } from '../features/share/ingest';
import { useDbQuery } from '../hooks/useDbQuery';
import { prettyDate } from '../lib/dates';
import { goBack } from '../lib/nav';
import { Button, Card, Row, Screen, T } from '../ui/components';
import { space, useTheme } from '../ui/theme';

const HEADLINE: Record<ShareStatus, string> = {
  added: 'Added to your Bills inbox',
  enriched: 'Matched a payment already in your inbox',
  duplicate: 'Already in Hisaab',
  unrecognized: 'Couldn’t find a purchase in this',
};

const EXPLAIN: Record<ShareStatus, string> = {
  added: 'Check the details, then add it as an expense now or keep it in the inbox for later.',
  enriched: 'The same amount on the same day came in from your bank or a payment app. That entry now carries these details, so nothing is counted twice.',
  duplicate: 'You shared this before, or the same payment is already recorded. Nothing new was added.',
  unrecognized: 'No total amount was found (or it looks like an offer, a failed payment or a cancelled order). You can still add it yourself.',
};

function compact(o: Record<string, string | null | undefined>): Record<string, string> {
  return Object.fromEntries(Object.entries(o).filter((e): e is [string, string] => !!e[1]));
}

export default function SharedScreen() {
  const t = useTheme();
  const params = useLocalSearchParams<{ draft?: string; status?: string }>();
  const status: ShareStatus = (['added', 'enriched', 'duplicate', 'unrecognized'] as const).find((s) => s === params.status) ?? 'unrecognized';
  const draftId = typeof params.draft === 'string' ? params.draft : undefined;

  const data = useDbQuery(
    (db) => {
      const d = draftId ? getDraft(db, draftId) : undefined;
      const cat = d?.suggestedCategoryId ? db.select().from(categories).where(eq(categories.id, d.suggestedCategoryId)).get() : undefined;
      return { d, cat };
    },
    [draftId],
  );
  const d = data.d;
  const sharedText = getLastShare()?.payload.text ?? '';

  const amount = d ? minorToDecimalString(d.amountMinor, d.currency) : undefined;
  const pending = d?.status === 'pending';
  const credit = d?.direction === 'credit';

  const addNow = () => {
    if (!d) {
      router.replace('/expense/new');
      return;
    }
    if (credit) {
      router.replace({ pathname: '/income/new', params: compact({ amount, description: d.merchant ?? '', receivedOn: d.occurredOn, categoryId: d.suggestedCategoryId, draftId: d.id }) });
    } else {
      router.replace({
        pathname: '/expense/new',
        params: compact({ amount, description: d.merchant ?? '', spentOn: d.occurredOn, categoryId: d.suggestedCategoryId, groupId: d.suggestedGroupId, draftId: d.id }),
      });
    }
  };
  const discard = () => {
    if (d) dismissDraft(getDb().db, d.id);
    goBack('/bills');
  };

  return (
    <Screen scroll>
      <T variant="h2" accessibilityRole="header" style={{ marginTop: space.md }}>
        {HEADLINE[status]}
      </T>
      <T muted style={{ marginTop: space.xs }}>
        {EXPLAIN[status]}
      </T>

      {d ? (
        <Card style={{ marginTop: space.md }}>
          <T variant="h1" color={credit ? t.owed : t.text} accessibilityLabel={`${credit ? 'Money in' : 'Spent'} ${formatMoney(d.amountMinor, d.currency)}`}>
            {credit ? '+' : ''}
            {formatMoney(d.amountMinor, d.currency)}
          </T>
          <Row title={d.merchant ?? (credit ? 'Money received' : 'Purchase')} subtitle={[prettyDate(d.occurredOn), d.reference ? `Ref ${d.reference}` : null].filter(Boolean).join(' · ')} />
          <Row title="Category" subtitle={data.cat ? `${data.cat.icon} ${data.cat.name}` : 'Not sure yet: pick one when adding'} />
        </Card>
      ) : null}

      {status === 'unrecognized' && sharedText ? (
        <Card style={{ marginTop: space.md }}>
          <T variant="small" muted>
            What was shared
          </T>
          <T variant="small" numberOfLines={12} style={{ marginTop: space.xs }}>
            {sharedText}
          </T>
        </Card>
      ) : null}

      <View style={{ marginTop: space.lg, gap: space.sm }}>
        {status === 'unrecognized' ? (
          <Button title="Add expense manually" onPress={addNow} />
        ) : pending ? (
          <>
            <Button title={credit ? 'Add as income' : 'Add expense'} onPress={addNow} />
            <Button title="Keep in inbox" variant="secondary" onPress={() => router.replace('/bills')} />
            <Button title="Discard" variant="ghost" onPress={discard} accessibilityLabel="Discard this draft" />
          </>
        ) : (
          <Button title="Open Bills inbox" variant="secondary" onPress={() => router.replace('/bills')} />
        )}
      </View>
    </Screen>
  );
}
