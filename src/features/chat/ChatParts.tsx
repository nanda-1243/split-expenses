/**
 * Building blocks shared by the group Chat tab and the comments on an expense:
 * a message bubble, the composer (send / edit), the per-message action sheet
 * (edit, delete, report, block) and the "chat is local only" banner.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, Modal, Pressable, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getDb } from '../../db/client';
import { acceptChatRules, blockPerson, chatRulesAccepted, deleteMessage, editMessage, MAX_MESSAGE_LENGTH, MessageRuleError, sendMessage, type MessageItem, type ReportReason } from '../../db/repo/messages';
import { useReducedMotion } from '../../lib/motion';
import { CHAT_RULES_URL } from '../../lib/webPages';
import { useAuth } from '../../sync/auth';
import { syncNow } from '../../sync';
import { Button, Chip, Field, T } from '../../ui/components';
import { confirmAction, notify } from '../../ui/confirm';
import { space, useTheme } from '../../ui/theme';
import { hasDeveloperContact, reportMailto } from './contact';
import { clockTime, dayLabel } from './format';
import { reportMessage } from './report';

export { sameDay } from './format';

const ERRORS: Record<string, string> = {
  EMPTY: 'Write something first.',
  TOO_LONG: `Messages can be up to ${MAX_MESSAGE_LENGTH} characters.`,
  NOT_AUTHOR: 'Only the person who wrote a message can change it.',
  NOT_FOUND: 'That message is no longer here.',
  DELETED: 'That message was deleted.',
};

function explain(e: unknown) {
  notify(e instanceof MessageRuleError ? (ERRORS[e.code] ?? 'Could not send') : 'Could not send', e instanceof MessageRuleError ? undefined : String(e));
}

// ---------------------------------------------------------------- bubble

export function MessageBubble({ item, showAuthor, showExpense = true, onPress }: { item: MessageItem; showAuthor: boolean; showExpense?: boolean; onPress: () => void }) {
  const t = useTheme();
  const mine = item.mine;
  const meta = `${clockTime(item.createdAt)}${item.editedAt && !item.deleted ? ' · edited' : ''}`;
  const label = item.deleted
    ? `${item.authorName}, ${clockTime(item.createdAt)}: message deleted`
    : `${item.authorName}, ${meta}${item.expenseId && showExpense ? `, on ${item.expenseDescription ?? 'an expense'}` : ''}: ${item.body}`;
  return (
    <View style={{ alignItems: mine ? 'flex-end' : 'flex-start', marginTop: showAuthor ? space.sm : 2 }}>
      {showAuthor && !mine ? (
        <T variant="caption" muted style={{ marginLeft: space.sm, marginBottom: 2 }}>
          {item.authorName}
        </T>
      ) : null}
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint="Opens actions for this message"
        testID={`message-${item.id}`}
        style={({ pressed }) => ({
          maxWidth: '82%',
          backgroundColor: mine ? t.primary : t.panel,
          borderColor: t.panelBorder,
          borderWidth: mine ? 0 : 1,
          borderRadius: t.radius.lg,
          borderBottomRightRadius: mine ? 4 : t.radius.lg,
          borderBottomLeftRadius: mine ? t.radius.lg : 4,
          paddingHorizontal: space.md,
          paddingVertical: space.sm,
          opacity: pressed ? 0.85 : 1,
        })}
      >
        {item.expenseId && showExpense ? (
          <T variant="caption" color={mine ? t.primaryText : t.primary} style={{ fontWeight: '700', marginBottom: 2 }}>
            {item.expenseDescription ?? 'An expense'}
          </T>
        ) : null}
        {item.deleted ? (
          <T style={{ fontStyle: 'italic' }} color={mine ? t.primaryText : t.textMuted}>
            Message deleted
          </T>
        ) : (
          <T color={mine ? t.primaryText : t.text}>
            {item.body}
          </T>
        )}
        <T variant="caption" color={mine ? t.primaryText : t.textMuted} style={{ alignSelf: 'flex-end', marginTop: 2, opacity: 0.8 }}>
          {meta}
        </T>
      </Pressable>
    </View>
  );
}

export function DaySeparator({ iso }: { iso: string }) {
  const t = useTheme();
  return (
    <View style={{ alignItems: 'center', marginVertical: space.sm }}>
      <T variant="caption" color={t.textMuted} style={{ backgroundColor: t.chip, paddingHorizontal: 10, paddingVertical: 2, borderRadius: t.radius.pill }}>
        {dayLabel(iso)}
      </T>
    </View>
  );
}

// ---------------------------------------------------------------- composer

export function Composer({
  groupId,
  expenseId = null,
  expenseLabel,
  onClearExpense,
  editing,
  onDoneEditing,
  placeholder = 'Message',
}: {
  groupId: string;
  /** Post as a comment on this expense. */
  expenseId?: string | null;
  expenseLabel?: string | null;
  onClearExpense?: () => void;
  editing: MessageItem | null;
  onDoneEditing: () => void;
  placeholder?: string;
}) {
  const t = useTheme();
  // Callers remount the composer (key) when editing starts or ends, so this initialiser is enough.
  const [text, setText] = useState(() => editing?.body ?? '');
  const left = MAX_MESSAGE_LENGTH - text.trim().length;
  const [rules, setRules] = useState(false);

  const submit = () => {
    if (!chatRulesAccepted(getDb().db)) {
      setRules(true);
      return;
    }
    try {
      const { db } = getDb();
      if (editing) {
        editMessage(db, editing.id, text);
        onDoneEditing();
      } else {
        sendMessage(db, { groupId, expenseId, body: text });
        onClearExpense?.();
      }
      setText('');
      void syncNow(); // queued offline; sends now when sync is on
    } catch (e) {
      explain(e);
    }
  };

  return (
    <View style={{ paddingTop: space.sm }}>
      {editing ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
          <T variant="small" muted>
            Editing your message
          </T>
          <Pressable
            onPress={() => {
              setText('');
              onDoneEditing();
            }}
            accessibilityRole="button"
            hitSlop={8}
          >
            <T variant="small" color={t.primary}>
              Cancel
            </T>
          </Pressable>
        </View>
      ) : expenseId ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }} testID="chat-attached-expense">
          <T variant="small" color={t.primary} style={{ fontWeight: '700', flex: 1 }} numberOfLines={1}>
            💬 Commenting on {expenseLabel ?? 'an expense'}
          </T>
          {onClearExpense ? (
            <Pressable onPress={onClearExpense} accessibilityRole="button" accessibilityLabel="Stop commenting on the expense" hitSlop={8}>
              <T variant="small" color={t.primary}>
                ✕
              </T>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={placeholder}
          placeholderTextColor={t.textMuted}
          accessibilityLabel={editing ? 'Edit message' : placeholder}
          multiline
          maxLength={MAX_MESSAGE_LENGTH + 200}
          testID="chat-input"
          style={{
            flex: 1,
            maxHeight: 120,
            color: t.text,
            fontFamily: t.face.regular,
            borderWidth: 1,
            borderColor: t.inputBorder,
            borderRadius: t.radius.lg,
            paddingHorizontal: space.md,
            paddingTop: 10,
            paddingBottom: 10,
            fontSize: 16,
          }}
        />
        <Pressable
          onPress={submit}
          disabled={!text.trim() || left < 0}
          accessibilityRole="button"
          accessibilityLabel={editing ? 'Save edit' : 'Send'}
          accessibilityState={{ disabled: !text.trim() || left < 0 }}
          testID="chat-send"
          style={({ pressed }) => ({
            minWidth: 64,
            minHeight: 44,
            borderRadius: t.radius.lg,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: t.primary,
            opacity: !text.trim() || left < 0 ? 0.45 : pressed ? 0.8 : 1,
          })}
        >
          <T color={t.primaryText} style={{ fontWeight: '700' }}>
            {editing ? 'Save' : 'Send'}
          </T>
        </Pressable>
      </View>
      {rules ? (
        <ChatRules
          onAgree={() => {
            acceptChatRules(getDb().db);
            setRules(false);
            submit();
          }}
          onCancel={() => setRules(false)}
        />
      ) : null}
      {left < 200 ? (
        <T variant="caption" color={left < 0 ? t.danger : t.textMuted} style={{ marginTop: 2 }}>
          {left < 0 ? `${-left} characters too many` : `${left} characters left`}
        </T>
      ) : null}
    </View>
  );
}

/** Shown once, before the first message from this phone. */
export function ChatRules({ onAgree, onCancel }: { onAgree: () => void; onCancel: () => void }) {
  const t = useTheme();
  const reducedMotion = useReducedMotion();
  return (
    <Modal visible transparent animationType={reducedMotion ? 'none' : 'fade'} onRequestClose={onCancel}>
      <View style={{ flex: 1, backgroundColor: t.overlay, justifyContent: 'center', padding: space.lg }}>
        <View style={{ backgroundColor: t.bg, borderRadius: t.radius.lg, padding: space.lg, gap: space.sm }} testID="chat-rules">
          <T variant="h3" header>
            Before your first message
          </T>
          <T>Everyone in this group can read what you write here, and it syncs to their phones.</T>
          <T>• Be kind. No harassment, threats, hate, sexual content, scams or anything illegal.</T>
          <T>• Don’t share other people’s private details without asking.</T>
          <T>• Tap any message to report it or block its sender. Reports go to the Hisaab developer.</T>
          <T muted variant="small">Breaking these rules can get your sync account removed.</T>
          <Pressable onPress={() => void Linking.openURL(CHAT_RULES_URL)} accessibilityRole="link" hitSlop={6}>
            <T variant="small" color={t.primary} style={{ fontWeight: '700' }}>
              Read the full chat rules →
            </T>
          </Pressable>
          <Button title="Agree and send" onPress={onAgree} style={{ marginTop: space.sm }} />
          <Button title="Not now" variant="ghost" onPress={onCancel} />
        </View>
      </View>
    </Modal>
  );
}

// ---------------------------------------------------------------- actions

const REASONS: { key: ReportReason; label: string }[] = [
  { key: 'spam', label: 'Spam' },
  { key: 'abuse', label: 'Abusive or harmful' },
  { key: 'other', label: 'Something else' },
];

export function MessageSheet({ item, onClose, onEdit }: { item: MessageItem | null; onClose: () => void; onEdit: (m: MessageItem) => void }) {
  if (!item) return null;
  return <SheetBody key={item.id} item={item} onClose={onClose} onEdit={onEdit} />;
}

function SheetBody({ item, onClose, onEdit }: { item: MessageItem; onClose: () => void; onEdit: (m: MessageItem) => void }) {
  const t = useTheme();
  const reducedMotion = useReducedMotion();
  const { user } = useAuth();
  const [mode, setMode] = useState<'actions' | 'report'>('actions');
  const [reason, setReason] = useState<ReportReason>('spam');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const close = () => onClose();
  const remove = () =>
    confirmAction('Delete message?', 'It disappears for everyone in the group once your phone syncs.', 'Delete', () => {
      try {
        deleteMessage(getDb().db, item.id);
        void syncNow();
      } catch (e) {
        explain(e);
      }
      close();
    });
  const block = () =>
    confirmAction(
      `Block ${item.authorName}?`,
      'You will no longer see their messages and comments on this phone. They are not told, and expenses with them are not affected. Undo in Settings → Privacy & security.',
      'Block',
      () => {
        blockPerson(getDb().db, item.authorPersonId);
        close();
      },
    );
  const sendReport = async () => {
    setBusy(true);
    try {
      const r = await reportMessage(getDb().db, item.id, reason, note);
      close();
      notify(
        'Report recorded',
        r.sent
          ? 'Thanks. The report was sent to the Hisaab developer for review.'
          : user
            ? 'Saved on this phone. It could not be sent right now; you can also email the developer from this sheet.'
            : 'Saved on this phone. Turn on sync to send reports, or email the developer.',
      );
    } finally {
      setBusy(false);
    }
  };

  const action = (label: string, onPress: () => void, danger = false, testID?: string) => (
    <Pressable
      key={label}
      onPress={onPress}
      accessibilityRole="button"
      testID={testID}
      style={({ pressed }) => ({ paddingVertical: 14, paddingHorizontal: space.lg, opacity: pressed ? 0.7 : 1 })}
    >
      <T variant="h3" color={danger ? t.danger : t.text}>
        {label}
      </T>
    </Pressable>
  );

  return (
    <Modal visible transparent animationType={reducedMotion ? 'none' : 'fade'} onRequestClose={close}>
      <Pressable style={{ flex: 1, backgroundColor: t.overlay }} onPress={close} accessibilityLabel="Close" accessibilityRole="button" />
      <SafeAreaView edges={['bottom']} style={{ backgroundColor: t.bg, borderTopLeftRadius: t.radius.lg, borderTopRightRadius: t.radius.lg }}>
        <View style={{ padding: space.lg, paddingBottom: space.sm }}>
          <T variant="small" muted numberOfLines={2}>
            {item.deleted ? 'Message deleted' : `${item.authorName}: ${item.body}`}
          </T>
        </View>
        {mode === 'actions' ? (
          <View>
            {item.expenseId && item.expenseDescription
              ? action('Open expense', () => {
                  close();
                  router.push(`/expense/new?id=${item.expenseId}` as never);
                })
              : null}
            {item.mine && !item.deleted ? action('Edit', () => {
              onEdit(item);
              close();
            }, false, 'message-edit') : null}
            {item.mine && !item.deleted ? action('Delete', remove, true, 'message-delete') : null}
            {!item.mine ? action('Report message', () => setMode('report'), false, 'message-report') : null}
            {!item.mine ? action(`Block ${item.authorName}`, block, true, 'message-block') : null}
            {action('Cancel', close)}
          </View>
        ) : (
          <View style={{ paddingHorizontal: space.lg, paddingBottom: space.lg }}>
            <T variant="h3" header style={{ marginBottom: space.sm }}>
              Why are you reporting this?
            </T>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md }}>
              {REASONS.map((r) => (
                <Chip key={r.key} label={r.label} active={reason === r.key} onPress={() => setReason(r.key)} />
              ))}
            </View>
            <Field placeholder="Anything else (optional)" value={note} onChangeText={setNote} maxLength={1000} accessibilityLabel="Report details" />
            <Button title="Send report" onPress={() => void sendReport()} loading={busy} />
            {hasDeveloperContact() ? (
              <Button title="Email the developer instead" variant="ghost" onPress={() => void Linking.openURL(reportMailto(item.id, reason))} style={{ marginTop: space.sm }} />
            ) : null}
            <Button title="Back" variant="ghost" onPress={() => setMode('actions')} style={{ marginTop: space.xs }} />
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
}

// ---------------------------------------------------------------- local-mode banner

/** Shown while nobody else can receive what is written here. */
export function LocalModeBanner({ othersJoined }: { othersJoined: boolean }) {
  const t = useTheme();
  const { configured, user } = useAuth();
  if (user && othersJoined) return null;
  const text = !user
    ? 'Chat reaches your friends once sync is on and they’ve joined this group from an invite. Until then, messages stay on this phone.'
    : 'Nobody else in this group has joined from an invite yet. Your messages will reach them once they do.';
  return (
    <View
      accessibilityRole="summary"
      style={{ backgroundColor: t.chip, borderRadius: t.radius.md, padding: space.md, marginTop: space.md, gap: space.xs }}
      testID="chat-local-banner"
    >
      <T variant="small">{text}</T>
      {!user && configured ? (
        <Pressable onPress={() => router.push('/account' as never)} accessibilityRole="link" hitSlop={6}>
          <T variant="small" color={t.primary} style={{ fontWeight: '700' }}>
            Turn on sync →
          </T>
        </Pressable>
      ) : null}
    </View>
  );
}
