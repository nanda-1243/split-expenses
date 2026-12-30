/**
 * Bills → Inbox: payments found in bank messages, payment notifications and shared receipts, and "remind me"
 * bills, waiting for a tap. When one looks like something that is already in Hisaab, its card says which
 * entry, and the person links it, picks another one, or says it's new. Nothing is linked by itself.
 */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AppState, Platform, Pressable, View } from 'react-native';
import { getDb } from '../../db/client';
import { linkDrafts, matchDrafts, sayNotSame, settleHints, type HisaabEntry, type SettleWith } from '../../db/repo/draftMatch';
import { dismissDrafts, ingestSmsText, listDrafts, restoreDrafts, type DraftListItem } from '../../db/repo/drafts';
import type { Match } from '../../domain/matchPayment';
import { formatMoney, minorToDecimalString } from '../../domain/money';
import { useDbQuery } from '../../hooks/useDbQuery';
import { prettyDate, todayIso } from '../../lib/dates';
import { Button, Card, Chip, Empty, Field, IconButton, SectionHeader, T } from '../../ui/components';
import { confirmAction } from '../../ui/confirm';
import { font, space, useTheme } from '../../ui/theme';
import { AutocaptureBanner } from '../autocapture/AutocaptureBanner';
import { hasSmsPermission, smsCaptureAvailable } from '../smscapture/native';
import { OlderMessages } from '../smscapture/OlderMessages';
import { byMonth, differenceWords } from './inboxList';
import { say, useNotice } from './notice';

/** From here on the list is folded into months: a year of messages is hundreds of cards. */
const LONG = 12;
/** How many cards of a month are drawn at a time. */
const PAGE = 20;

type Show = 'all' | 'found' | 'new';

export function Inbox() {
  const [granted, setGranted] = useState(hasSmsPermission);
  // Back from the Bank SMS screen, or from Android's settings.
  useFocusEffect(useCallback(() => setGranted(hasSmsPermission()), []));
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') setGranted(hasSmsPermission());
    });
    return () => sub.remove();
  }, []);

  const { drafts, matches, hints } = useDbQuery((db, me) => {
    const list = listDrafts(db);
    return { drafts: list, matches: matchDrafts(db, me, list), hints: settleHints(db, me, list) };
  });

  return (
    <View>
      <AutocaptureBanner />
      {smsCaptureAvailable ? (
        <Fold title="Older bank messages" startOpen={!granted || drafts.length === 0}>
          {granted ? (
            <>
              <T variant="small" muted style={{ marginBottom: space.sm }}>
                Bring in payments from messages that are already on this phone. They’re read here and never leave it.
              </T>
              <OlderMessages />
            </>
          ) : (
            <>
              <T variant="small" muted style={{ marginBottom: space.md }}>
                Hisaab can read the bank messages that are already on this phone, up to a year back. The next page shows what it reads, before Android asks you.
              </T>
              <Button title="Get older messages" onPress={() => router.push('/sms-capture')} />
            </>
          )}
        </Fold>
      ) : null}
      <Paste startOpen={!granted} />

      <SectionHeader title={`To review · ${drafts.length}`} />
      {drafts.length === 0 ? (
        <Empty
          emoji="📭"
          title="Inbox is clear"
          body={
            smsCaptureAvailable
              ? 'Bank messages wait here until you add, link or dismiss them. So do recurring bills set to “Remind me”, on their due date.'
              : 'Paste bank SMS above, or set a recurring bill to “Remind me” and it will wait here on its due date.'
          }
        />
      ) : (
        <Review drafts={drafts} matches={matches} hints={hints} />
      )}

      <HowItWorks granted={granted} />
    </View>
  );
}

// ---- getting messages in ------------------------------------------------------------------------

function Fold({ title, startOpen, children }: { title: string; startOpen: boolean; children: ReactNode }) {
  const t = useTheme();
  const [open, setOpen] = useState(startOpen);
  return (
    <Card style={{ marginBottom: space.md }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} hitSlop={12} onPress={() => setOpen(!open)} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md }}>
        <T variant="h3" style={{ flexShrink: 1 }}>
          {title}
        </T>
        <T color={t.primary}>{open ? 'Hide' : 'Show'}</T>
      </Pressable>
      {open ? <View style={{ marginTop: space.xs }}>{children}</View> : null}
    </Card>
  );
}

function Paste({ startOpen }: { startOpen: boolean }) {
  const [paste, setPaste] = useState('');
  const ingest = () => {
    const r = ingestSmsText(getDb().db, paste, todayIso());
    const parts = [
      r.added ? `Found ${r.added} new transaction${r.added === 1 ? '' : 's'}` : 'No new transactions',
      r.duplicates ? `${r.duplicates} already in your inbox` : null,
      r.rejected ? `${r.rejected} skipped (OTPs, offers, reminders, balance alerts)` : null,
    ].filter(Boolean);
    say({ text: parts.join(' · ') });
    if (r.added) setPaste('');
  };
  return (
    <Fold title="Paste bank SMS" startOpen={startOpen}>
      <T variant="small" muted style={{ marginBottom: space.sm }}>
        Copy one or many transaction messages from your SMS app. We read amount, payee, date and UPI ref, on your phone only.
        {Platform.OS === 'android' && !smsCaptureAvailable ? ' That works for old messages too. Only the Google Play version of Hisaab can read them by itself.' : ''}
      </T>
      <Field
        accessibilityLabel="Paste bank SMS"
        placeholder="e.g. Rs.250.00 debited from A/c XX1234 to swiggy@icici on 12-12-24. UPI Ref 4345…"
        value={paste}
        onChangeText={setPaste}
        multiline
        style={{ minHeight: 96, textAlignVertical: 'top' }}
      />
      <Button title="Find transactions" onPress={ingest} disabled={!paste.trim()} />
    </Fold>
  );
}

/** What was just done, with Undo. Sits under the page, so it's in sight however long the list is. */
export function NoticeBar() {
  const t = useTheme();
  const notice = useNotice();
  if (!notice) return null;
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingLeft: space.lg, paddingRight: space.sm, paddingVertical: space.xs, backgroundColor: t.chipActive, borderTopWidth: Math.max(1, t.rule), borderTopColor: t.border }}
    >
      <T style={{ flex: 1 }} numberOfLines={2}>
        {notice.text}
      </T>
      {notice.undo ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={10}
          onPress={() => {
            restoreDrafts(getDb().db, notice.undo!);
            say(null);
          }}
        >
          <T variant="h3" color={t.primary}>
            Undo
          </T>
        </Pressable>
      ) : null}
      <IconButton icon="x" label="Close" size={18} color={t.text} onPress={() => say(null)} />
    </View>
  );
}

// ---- going through them -------------------------------------------------------------------------

type Matches = Map<string, Match<HisaabEntry>>;
type Hints = Map<string, SettleWith>;

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

function dismiss(list: readonly DraftListItem[]) {
  dismissDrafts(getDb().db, list.map((d) => d.id));
  const [d] = list;
  say({ text: list.length === 1 ? `Dismissed ${formatMoney(d.amountMinor, d.currency)}${d.merchant ? ` · ${d.merchant}` : ''}` : `Dismissed ${plural(list.length, 'message')}`, undo: list.map((x) => x.id) });
}

function Review({ drafts, matches, hints }: { drafts: DraftListItem[]; matches: Matches; hints: Hints }) {
  const [picked, setShow] = useState<Show>('all');
  const found = drafts.filter((d) => matches.has(d.id));
  // The filter goes when there is nothing left to tell apart.
  const show: Show = found.length === 0 || found.length === drafts.length ? 'all' : picked;
  const list = show === 'all' ? drafts : show === 'found' ? found : drafts.filter((d) => !matches.has(d.id));
  const sure = list.filter((d) => matches.get(d.id)?.sure);

  const linkAll = () =>
    confirmAction(`Link ${plural(sure.length, 'message')}?`, 'Each one has the same amount as something you already added, on that day or one day apart. They leave your inbox, and nothing you added changes.', 'Link all', () => {
      linkDrafts(getDb().db, sure.map((d) => ({ draftId: d.id, entryId: matches.get(d.id)!.entry.id })));
      say({ text: `Linked ${plural(sure.length, 'message')}`, undo: sure.map((d) => d.id) });
    });

  const card = (d: DraftListItem) => <DraftCard key={d.id} d={d} match={matches.get(d.id)} hint={hints.get(d.id)} />;
  const months = byMonth(list, todayIso());
  return (
    <View>
      {found.length > 0 && found.length < drafts.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: space.xs }}>
          <Chip label={`All ${drafts.length}`} active={show === 'all'} onPress={() => setShow('all')} />
          <Chip label={`Already here? ${found.length}`} active={show === 'found'} onPress={() => setShow('found')} />
          <Chip label={`New ${drafts.length - found.length}`} active={show === 'new'} onPress={() => setShow('new')} />
        </View>
      ) : null}
      {show !== 'new' && sure.length > 1 ? (
        <View style={{ marginBottom: space.md }}>
          <T variant="small" muted style={{ marginBottom: space.sm }}>
            {plural(sure.length, 'message')} have the same amount and day as something you already added.
          </T>
          <Button title={`Link all ${sure.length}`} variant="secondary" onPress={linkAll} accessibilityLabel={`Link the ${sure.length} messages that match exactly`} />
        </View>
      ) : null}
      {list.length <= LONG ? (
        list.map(card)
      ) : (
        <>
          {months.map((m, i) => (
            <Month key={`${show}-${m.ym}`} label={m.label} items={m.items} startOpen={i === 0} card={card} />
          ))}
          <T variant="small" muted style={{ marginTop: space.sm }}>
            Add the ones you want, then dismiss the rest of a month in one go.
          </T>
        </>
      )}
    </View>
  );
}

function Month({ label, items, startOpen, card }: { label: string; items: DraftListItem[]; startOpen: boolean; card: (d: DraftListItem) => ReactNode }) {
  const t = useTheme();
  const [open, setOpen] = useState(startOpen);
  const [shown, setShown] = useState(PAGE);
  const rest = items.length - shown;
  const dismissAll = () => confirmAction(`Dismiss ${plural(items.length, 'message')} from ${label}?`, 'They leave your inbox, and don’t come back when you look for older messages again.', 'Dismiss all', () => dismiss(items));
  return (
    <View style={{ marginBottom: space.sm }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${label}, ${plural(items.length, 'message')}`}
        onPress={() => setOpen(!open)}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, borderBottomWidth: Math.max(1, t.rule), borderBottomColor: t.border, marginBottom: open ? space.md : 0, opacity: pressed ? 0.6 : 1 })}
      >
        <T variant="h3">
          {label} · {items.length}
        </T>
        <T color={t.primary}>{open ? 'Hide' : 'Show'}</T>
      </Pressable>
      {open ? (
        <>
          {items.slice(0, shown).map(card)}
          {rest > 0 ? <Button title={`Show ${Math.min(PAGE, rest)} more`} variant="secondary" onPress={() => setShown(shown + PAGE)} accessibilityLabel={`Show ${Math.min(PAGE, rest)} more from ${label}`} /> : null}
          <Button title={`Dismiss all ${items.length}`} variant="ghost" onPress={dismissAll} accessibilityLabel={`Dismiss all ${items.length} from ${label}`} />
        </>
      ) : null}
    </View>
  );
}

function DraftCard({ d, match, hint }: { d: DraftListItem; match?: Match<HisaabEntry>; hint?: SettleWith }) {
  const t = useTheme();
  const credit = d.direction === 'credit';
  const title = d.merchant ?? (credit ? 'Money received' : 'Payment');
  const meta = [prettyDate(d.occurredOn), d.account ? `A/c ••${d.account}` : null, draftSourceLabel(d), d.reference ? `Ref ${d.reference}` : null].filter(Boolean);
  const amount = minorToDecimalString(d.amountMinor, d.currency);

  const addExpense = () =>
    router.push({
      pathname: '/expense/new',
      params: compact({ amount, description: d.merchant ?? '', spentOn: d.occurredOn, categoryId: d.suggestedCategoryId, groupId: d.suggestedGroupId, draftId: d.id }),
    });
  const addIncome = () =>
    router.push({
      pathname: '/income/new',
      params: compact({ amount, description: d.merchant ?? '', receivedOn: d.occurredOn, categoryId: d.suggestedCategoryId, draftId: d.id }),
    });
  const find = () => router.push({ pathname: '/match', params: { draftId: d.id } });
  const link = (e: HisaabEntry) => {
    linkDrafts(getDb().db, [{ draftId: d.id, entryId: e.id }]);
    say({ text: `Linked to ${e.title}`, undo: [d.id] });
  };
  const settle = (w: SettleWith) =>
    router.push({ pathname: '/settle', params: { groupId: w.groupId, from: w.from, to: w.to, amount: String(w.debtMinor), currency: 'INR', draftId: d.id } });

  return (
    <Card style={{ marginBottom: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md }}>
        <View style={{ flex: 1 }}>
          <T variant="h3" numberOfLines={1}>
            {title}
          </T>
          <T variant="small" muted numberOfLines={1}>
            {meta.join(' · ')}
          </T>
        </View>
        <T variant="h3" color={credit ? t.owed : t.text} style={font.money}>
          {credit ? '+' : '−'}
          {formatMoney(d.amountMinor, d.currency)}
        </T>
      </View>

      {match ? (
        <>
          <Suggested d={d} e={match.entry} />
          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
            <Button title="Yes, link it" onPress={() => link(match.entry)} style={{ flex: 1 }} accessibilityLabel={`Yes, link ${title} to ${match.entry.title}`} />
            <Button title="Pick another" variant="secondary" onPress={find} accessibilityLabel={`Pick another entry for ${title}`} />
          </View>
          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.xs }}>
            <Button title="It’s new" variant="ghost" onPress={() => sayNotSame(getDb().db, d.id, match.entry.id)} style={{ flex: 1 }} accessibilityLabel={`${title} is new, not ${match.entry.title}`} />
            <Button title="Dismiss" variant="ghost" onPress={() => dismiss([d])} style={{ flex: 1 }} accessibilityLabel={`Dismiss ${title}`} />
          </View>
        </>
      ) : (
        <>
          {d.categoryName && (
            <View style={{ flexDirection: 'row', marginTop: space.sm }}>
              <Chip label={`${d.categoryIcon ?? ''} ${d.categoryName}`.trim()} />
            </View>
          )}
          {hint ? (
            <View style={{ marginTop: space.sm, gap: space.sm }}>
              <T variant="small" muted>
                {credit ? `${hint.name} owes you` : `You owe ${hint.name}`} {formatMoney(hint.debtMinor, 'INR')} in {hint.groupName}.
              </T>
              <Button title={`Settle up with ${hint.name}`} variant="secondary" onPress={() => settle(hint)} accessibilityLabel={`${title} was settling up with ${hint.name}`} />
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.sm }}>
            {credit ? (
              <>
                <Button title="Add as income" onPress={addIncome} style={{ flex: 1 }} accessibilityLabel={`Add ${title} as income`} />
                <Button title="Expense" variant="secondary" onPress={addExpense} accessibilityLabel={`Add ${title} as expense`} />
              </>
            ) : (
              <Button title="Add expense" onPress={addExpense} style={{ flex: 1 }} accessibilityLabel={`Add expense ${title}`} />
            )}
            <Button title="Dismiss" variant="ghost" onPress={() => dismiss([d])} accessibilityLabel={`Dismiss ${title}`} />
          </View>
          {d.currency === 'INR' ? <Button title="Already added? Find it" variant="ghost" onPress={find} style={{ paddingVertical: 8, marginTop: space.xs }} accessibilityLabel={`Find ${title} in Hisaab`} /> : null}
        </>
      )}
    </Card>
  );
}

/** The entry it could be, and how that one differs from the bank's message. */
function Suggested({ d, e }: { d: DraftListItem; e: HisaabEntry }) {
  const t = useTheme();
  return (
    <View style={{ marginTop: space.md, padding: space.md, borderRadius: t.radius.md, borderWidth: Math.max(1, t.rule), borderColor: t.inputBorder, gap: 2 }}>
      <T variant="small" muted>
        Is it this one, already in Hisaab?
      </T>
      <View style={{ flexDirection: 'row', gap: space.md }}>
        <T variant="h3" numberOfLines={2} style={{ flex: 1 }}>
          {e.title}
        </T>
        <T variant="h3" style={font.money}>
          {formatMoney(e.shownMinor, e.currency)}
        </T>
      </View>
      <T variant="small" muted>
        {[e.groupName ?? (e.kind === 'income' ? 'Income' : 'Personal'), prettyDate(e.on)].join(' · ')}
      </T>
      <T variant="small">{differenceWords(d, e)}</T>
    </View>
  );
}

function HowItWorks({ granted }: { granted: boolean }) {
  return (
    <View style={{ marginTop: space.lg }}>
      <Fold title="How auto-import works" startOpen={false}>
        <View style={{ gap: space.sm, marginTop: space.sm }}>
          {smsCaptureAvailable ? (
            <T muted>
              {granted
                ? '• Bank messages come in as they arrive. Older bank messages, at the top, goes up to a year back when you ask.'
                : '• Allow SMS access (You & settings → Bank SMS) and bank messages come in as they arrive, and older ones, up to a year back, when you ask.'}
            </T>
          ) : null}
          <T muted>• When a message has the same or a similar amount as something you added around that day, it’s shown beside it. You decide: link it, pick another one, or say it’s new. Linking only clears the message; what you added stays as it is.</T>
          <T muted>• Paste works on every phone. Messages are read on the phone; the text never syncs and is wiped once you add, link or dismiss it.</T>
          <T muted>• On Android, turn on Auto-capture (You & settings → Auto-capture payments) to pick up payment notifications from Google Pay, PhonePe, bank apps and bank SMS automatically, without SMS permission. iOS doesn’t allow this, so paste stays the way there.</T>
          <T muted>• Food and grocery orders (Swiggy, Zomato, Zepto, Blinkit…) show up through your bank or UPI SMS. We deliberately don’t ask for your logins to those apps: that would mean holding your session tokens.</T>
          <T muted>• OTPs, offers, bill-due reminders and balance alerts are ignored. The same transaction is never imported twice.</T>
          <T muted>• Add Rules to file merchants into the right category or group automatically.</T>
        </View>
      </Fold>
    </View>
  );
}

/** Drop null/undefined/empty values so the editors receive only real params. */
function compact(o: Record<string, string | null | undefined>): Record<string, string> {
  return Object.fromEntries(Object.entries(o).filter((e): e is [string, string] => !!e[1]));
}

/** Where a draft came from, for its card: recurring rule, share, payment-app notification or SMS. */
function draftSourceLabel(d: DraftListItem): string {
  if (d.source === 'recurring') return '🔁 Recurring';
  if (d.source === 'share') return '📤 Shared';
  try {
    const p = d.payloadJson ? (JSON.parse(d.payloadJson) as { via?: string; app?: string; sender?: string }) : {};
    if (p.via === 'notification') return `🔔 ${p.app ?? 'Notification'}`;
    if (p.via === 'sms') return `📩 Bank SMS${p.sender ? ` (${p.sender})` : ''}`;
  } catch {
    // Old or hand-edited payloads: fall through to the plain label.
  }
  return '✉️ SMS';
}
