import { useEffect, useRef, useState } from 'react';
import { FlatList, View } from 'react-native';
import { getDb } from '../../db/client';
import { emitChange } from '../../db/events';
import { getExpense } from '../../db/repo/expenses';
import { lastRead, listGroupMessages, markRead, type MessageItem } from '../../db/repo/messages';
import { useDbQuery } from '../../hooks/useDbQuery';
import { nowIso } from '../../lib/dates';
import { Button, Empty } from '../../ui/components';
import { space } from '../../ui/theme';
import { useKeyboardOverlap, type ViewRef } from '../../ui/useKeyboardOverlap';
import { Composer, DaySeparator, LocalModeBanner, MessageBubble, MessageSheet, sameDay } from '../chat/ChatParts';
import { setActiveChat } from '../chat/notify';
import { useChatRealtime } from '../chat/realtime';
import type { GroupCtx } from './shared';

const PAGE = 50;

/** Group chat: every message and expense comment of the group, newest at the bottom. */
export function ChatTab({ ctx, initialExpenseId }: { ctx: GroupCtx; initialExpenseId?: string }) {
  const groupId = ctx.group.id;
  const [attach, setAttach] = useState<string | null>(initialExpenseId ?? null);
  const [limit, setLimit] = useState(PAGE);
  const [sheet, setSheet] = useState<MessageItem | null>(null);
  const [editing, setEditing] = useState<MessageItem | null>(null);
  const root = useRef<ViewRef>(null);
  const keyboard = useKeyboardOverlap(root);
  useChatRealtime(groupId);

  useEffect(() => {
    setActiveChat(groupId);
    return () => setActiveChat(null);
  }, [groupId]);

  const data = useDbQuery(
    (db) => {
      const rows = listGroupMessages(db, groupId, { limit: limit + 1 });
      const hasMore = rows.length > limit;
      const exp = attach ? getExpense(db, attach) : undefined;
      return { items: hasMore ? rows.slice(1) : rows, hasMore, attachLabel: exp && !exp.deletedAt && exp.groupId === groupId ? exp.description : null };
    },
    [groupId, limit, attach],
  );
  const othersJoined = ctx.members.some((m) => m.id !== ctx.me && !!m.userId);

  // Reading the chat marks it read (never earlier than the newest message, whatever the clocks say).
  const newest = data.items.at(-1)?.createdAt ?? '';
  useEffect(() => {
    const { db } = getDb();
    const before = lastRead(db, groupId);
    const now = nowIso();
    markRead(db, groupId, newest > now ? newest : now);
    if (lastRead(db, groupId) !== before) emitChange('messages');
  }, [groupId, newest]);

  // Inverted list: index 0 is the newest message, drawn at the bottom.
  const list = [...data.items].reverse();

  return (
    <View ref={root} style={{ flex: 1, paddingBottom: keyboard }}>
      <LocalModeBanner othersJoined={othersJoined} />
      {list.length === 0 ? (
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <Empty emoji="💬" title="No messages yet" body="Plan the trip, ask who paid for what, or comment on an expense." />
        </View>
      ) : (
        <FlatList
          inverted
          data={list}
          keyExtractor={(m) => m.id}
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingVertical: space.sm }}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item, index }) => {
            const older = list[index + 1];
            const newDay = !older || !sameDay(older.createdAt, item.createdAt);
            return (
              <View>
                {newDay ? <DaySeparator iso={item.createdAt} /> : null}
                <MessageBubble item={item} showAuthor={newDay || older.authorPersonId !== item.authorPersonId} onPress={() => setSheet(item)} />
              </View>
            );
          }}
          ListFooterComponent={
            data.hasMore ? <Button title="Load earlier messages" variant="ghost" onPress={() => setLimit((n) => n + PAGE)} style={{ marginBottom: space.sm }} /> : undefined
          }
        />
      )}
      <Composer
        key={editing?.id ?? 'new'}
        groupId={groupId}
        expenseId={data.attachLabel ? attach : null}
        expenseLabel={data.attachLabel}
        onClearExpense={() => setAttach(null)}
        editing={editing}
        onDoneEditing={() => setEditing(null)}
        placeholder={data.attachLabel ? 'Add a comment' : 'Message'}
      />
      <MessageSheet item={sheet} onClose={() => setSheet(null)} onEdit={setEditing} />
    </View>
  );
}
