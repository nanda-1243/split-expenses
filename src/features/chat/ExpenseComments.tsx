import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { listExpenseComments, type MessageItem } from '../../db/repo/messages';
import { useDbQuery } from '../../hooks/useDbQuery';
import { Button, SectionHeader, T } from '../../ui/components';
import { space } from '../../ui/theme';
import { chatUrl } from './notify';
import { MessageBubble, MessageSheet } from './ChatParts';

/**
 * Comments on a group expense (shown when editing it). Writing happens in the group chat with the
 * expense attached, a screen built to keep the composer above the keyboard; each comment also
 * shows up in the chat timeline labelled with the expense.
 */
export function ExpenseComments({ expenseId, groupId }: { expenseId: string; groupId: string }) {
  const comments = useDbQuery((db) => listExpenseComments(db, expenseId), [expenseId]);
  const [sheet, setSheet] = useState<MessageItem | null>(null);
  return (
    <View style={{ marginTop: space.xl }} testID="expense-comments">
      <SectionHeader title={comments.length ? `Comments (${comments.length})` : 'Comments'} />
      {comments.length === 0 ? (
        <T muted style={{ marginBottom: space.sm }}>
          Ask about this expense or explain it to the group.
        </T>
      ) : (
        comments.map((c, i) => (
          <MessageBubble key={c.id} item={c} showExpense={false} showAuthor={i === 0 || comments[i - 1].authorPersonId !== c.authorPersonId} onPress={() => setSheet(c)} />
        ))
      )}
      <Button
        title="Add a comment"
        variant="secondary"
        onPress={() => router.push(`${chatUrl(groupId)}&expense=${expenseId}` as never)}
        style={{ marginTop: space.md }}
      />
      <MessageSheet item={sheet} onClose={() => setSheet(null)} onEdit={() => router.push(chatUrl(groupId) as never)} />
    </View>
  );
}
