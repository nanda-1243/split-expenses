/** One line on an entry's own page about the bank messages behind it. Nothing is linked: no line. */
import { router } from 'expo-router';
import { billPayments } from '../../db/repo/draftMatch';
import { useDbQuery } from '../../hooks/useDbQuery';
import { Card, Row, T } from '../../ui/components';
import { space } from '../../ui/theme';
import { coveredWords } from './inboxList';

export function LinkedPayments({ entryId }: { entryId: string }) {
  const b = useDbQuery((db, me) => billPayments(db, me, entryId), [entryId]);
  if (!b?.payments.length) return null;
  const words = coveredWords(b);
  return (
    <Card style={{ paddingVertical: 0, marginVertical: space.md }}>
      <Row title="Bank payments" subtitle={words} right={<T muted>›</T>} onPress={() => router.push({ pathname: '/bill-payments', params: { id: entryId } })} accessibilityLabel={`Bank payments: ${words}`} />
    </Card>
  );
}
