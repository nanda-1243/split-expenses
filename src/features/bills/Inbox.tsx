/**
 * Bills → Inbox: payments found in bank messages, payment notifications and shared receipts, and "remind me"
 * bills, waiting for a tap. When one looks like something that is already in Hisaab, its card says which
 * entry, and the person links it, picks another one, or says it's new. Payments that add up to one bill
 * share a card, and so do several to one place within the hour. Nothing is linked or put together by itself.
 */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AppState, Platform, Pressable, View } from 'react-native';
import { getDb } from '../../db/client';
import { linkDrafts, matchDrafts, oneNewBill, sayApart, sayNotSame, settleHints, type HisaabEntry, type SettleWith } from '../../db/repo/draftMatch';
import { dismissDrafts, draftTime, ingestSmsText, listDrafts, restoreDrafts, type DraftListItem } from '../../db/repo/drafts';
import { formatClock } from '../../domain/clock';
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
import { byMonth, compact, coveredWords, differenceWords, inUnits, newExpense, payeeWords, plural, sourceWords, type Unit } from './inboxList';
import { say, sayLinked, useNotice } from './notice';

/** From here on the list is folded into months: a year of messages is hundreds of cards. */
const LONG = 12;
/** How many cards of a month are drawn at a time. */
const PAGE = 20;

/** Two or three buttons in one row: less room at their sides, so that the words stay on one line in every look. */
const TIGHT = { paddingHorizontal: space.xs };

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

  const { drafts, units, hints } = useDbQuery((db, me) => {
    const list = listDrafts(db);
    const matches = matchDrafts(db, me, list);
    const friends = settleHints(db, me, list);
    return { drafts: list, units: inUnits(list, matches, oneNewBill(list, matches, friends)), hints: friends };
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
        <Review units={units} hints={hints} />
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

/** What was just done, with Undo. Sits under the page, so it's in sight however long the list is; the add button reaches up into its lower edge. */
export function NoticeBar() {
  const t = useTheme();
  const notice = useNotice();
  if (!notice) return null;
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg, paddingLeft: space.lg, paddingRight: space.sm, paddingTop: space.sm, paddingBottom: space.lg, backgroundColor: t.chipActive, borderTopWidth: Math.max(1, t.rule), borderTopColor: t.border }}
    >
      <T style={{ flex: 1 }} numberOfLines={3}>
        {notice.text}
      </T>
      {notice.bill ? (
        <Pressable accessibilityRole="button" accessibilityLabel="See" accessibilityHint={`Shows the payments for ${notice.bill.title}`} hitSlop={10} onPress={() => router.push({ pathname: '/bill-payments', params: { id: notice.bill!.id } })}>
          <T variant="h3" color={t.primary}>
            See
          </T>
        </Pressable>
      ) : null}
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

type InboxCard = Unit<DraftListItem, Match<HisaabEntry>>;
type Hints = Map<string, SettleWith>;

/** Messages on some cards: what the numbers on this page count. */
const messages = (units: readonly InboxCard[]): DraftListItem[] => units.flatMap((u) => u.items);

function dismiss(list: readonly DraftListItem[]) {
  dismissDrafts(getDb().db, list.map((d) => d.id));
  const [d] = list;
  say({ text: list.length === 1 ? `Dismissed ${formatMoney(d.amountMinor, d.currency)}${d.merchant ? ` · ${d.merchant}` : ''}` : `Dismissed ${plural(list.length, 'message')}`, undo: list.map((x) => x.id) });
}

function Review({ units, hints }: { units: InboxCard[]; hints: Hints }) {
  const [picked, setShow] = useState<Show>('all');
  const found = units.filter((u) => u.match);
  const fresh = units.filter((u) => !u.match);
  // The filter goes when there is nothing left to tell apart.
  const show: Show = found.length === 0 || fresh.length === 0 ? 'all' : picked;
  const list = show === 'all' ? units : show === 'found' ? found : fresh;
  const sure = list.filter((u) => u.match?.sure);

  const linkAll = () =>
    confirmAction(`Link ${plural(sure.length, 'message')}?`, 'Each one has the same amount as something you already added, on that day or one day apart. They leave your inbox, and nothing you added changes.', 'Link all', () => {
      linkDrafts(getDb().db, sure.map((u) => ({ draftId: u.items[0].id, entryId: u.match!.entry.id })));
      say({ text: `Linked ${plural(sure.length, 'message')}`, undo: messages(sure).map((d) => d.id) });
    });

  const card = (u: InboxCard) => (u.items.length > 1 ? <TogetherCard key={u.items[0].id} u={u} /> : <DraftCard key={u.items[0].id} d={u.items[0]} match={u.match} hint={hints.get(u.items[0].id)} />);
  const months = byMonth(list, todayIso());
  return (
    <View>
      {found.length > 0 && fresh.length > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: space.xs }}>
          <Chip label={`All ${messages(units).length}`} active={show === 'all'} onPress={() => setShow('all')} />
          <Chip label={`Already here? ${messages(found).length}`} active={show === 'found'} onPress={() => setShow('found')} />
          <Chip label={`New ${messages(fresh).length}`} active={show === 'new'} onPress={() => setShow('new')} />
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

function Month({ label, items, startOpen, card }: { label: string; items: InboxCard[]; startOpen: boolean; card: (u: InboxCard) => ReactNode }) {
  const t = useTheme();
  const [open, setOpen] = useState(startOpen);
  const [shown, setShown] = useState(PAGE);
  const rest = items.length - shown;
  const all = messages(items);
  const dismissAll = () => confirmAction(`Dismiss ${plural(all.length, 'message')} from ${label}?`, 'They leave your inbox, and don’t come back when you look for older messages again.', 'Dismiss all', () => dismiss(all));
  return (
    <View style={{ marginBottom: space.sm }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${label}, ${plural(all.length, 'message')}`}
        onPress={() => setOpen(!open)}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, borderBottomWidth: Math.max(1, t.rule), borderBottomColor: t.border, marginBottom: open ? space.md : 0, opacity: pressed ? 0.6 : 1 })}
      >
        <T variant="h3">
          {label} · {all.length}
        </T>
        <T color={t.primary}>{open ? 'Hide' : 'Show'}</T>
      </Pressable>
      {open ? (
        <>
          {items.slice(0, shown).map(card)}
          {rest > 0 ? <Button title={`Show ${Math.min(PAGE, rest)} more`} variant="secondary" onPress={() => setShown(shown + PAGE)} accessibilityLabel={`Show ${Math.min(PAGE, rest)} more from ${label}`} /> : null}
          <Button title={`Dismiss all ${all.length}`} variant="ghost" onPress={dismissAll} accessibilityLabel={`Dismiss all ${all.length} from ${label}`} />
        </>
      ) : null}
    </View>
  );
}

/** Who, when and how much, on top of a card. */
function CardHead({ title, meta, minor, d }: { title: string; meta: string; minor: number; d: DraftListItem }) {
  const t = useTheme();
  const credit = d.direction === 'credit';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md }}>
      <View style={{ flex: 1 }}>
        <T variant="h3" numberOfLines={1}>
          {title}
        </T>
        <T variant="small" muted numberOfLines={1}>
          {meta}
        </T>
      </View>
      <T variant="h3" color={credit ? t.owed : t.text} style={font.money}>
        {credit ? '+' : '−'}
        {formatMoney(minor, d.currency)}
      </T>
    </View>
  );
}

/** Several payments as one: they add up to a bill that is here, or nothing is here yet and they were to one place. */
function TogetherCard({ u }: { u: InboxCard }) {
  const { items, match, total } = u;
  const [first] = items;
  const n = items.length;
  const ids = items.map((d) => d.id);
  const named = items.find((d) => d.merchant) ?? first;
  const title = payeeWords(named);
  const find = () => router.push({ pathname: '/match', params: { draftId: ids.join() } });
  const link = (e: HisaabEntry) => {
    const { db, me } = getDb();
    linkDrafts(db, ids.map((draftId) => ({ draftId, entryId: e.id })));
    sayLinked(db, me, ids, e);
  };
  const add = () => router.push({ pathname: '/expense/new', params: newExpense(items) });
  const apart = <Button title="They’re separate" variant="ghost" onPress={() => sayApart(getDb().db, ids)} style={{ flex: 1, ...TIGHT }} accessibilityLabel={`${title}: these ${n} payments are separate`} />;

  return (
    <Card style={{ marginBottom: space.md }}>
      <CardHead title={title} meta={`${n} payments · ${prettyDate(first.occurredOn)}`} minor={total} d={first} />
      <View style={{ marginTop: space.sm, gap: 2 }}>
        {items.map((d) => {
          const time = draftTime(d);
          return (
            <View key={d.id} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md }}>
              <T muted numberOfLines={1} style={{ flex: 1 }}>
                {[time ? formatClock(time) : prettyDate(d.occurredOn), payeeWords(d) === title ? null : payeeWords(d)].filter(Boolean).join(' · ')}
              </T>
              <T muted style={font.money}>
                {formatMoney(d.amountMinor, d.currency)}
              </T>
            </View>
          );
        })}
      </View>
      {match ? (
        <>
          <Suggested ask="Do these add up to this one, already in Hisaab?" bank={{ amountMinor: total, occurredOn: first.occurredOn }} match={match} />
          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
            <Button title={n === 2 ? 'Yes, link both' : `Yes, link all ${n}`} onPress={() => link(match.entry)} style={{ flex: 1 }} accessibilityLabel={`Yes, link ${n} payments to ${match.entry.title}`} />
            <Button title="Pick another" variant="secondary" onPress={find} accessibilityLabel={`Pick another entry for these ${n} payments`} />
          </View>
          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.xs }}>
            <Button title="It’s new" variant="ghost" onPress={() => sayNotSame(getDb().db, ids, match.entry.id)} style={{ flex: 1 }} accessibilityLabel={`${title} is new, not ${match.entry.title}`} />
            {apart}
          </View>
        </>
      ) : (
        <>
          <T variant="small" style={{ marginTop: space.md }}>
            {n} payments to one place {items.every(draftTime) ? 'within an hour' : 'on one day'}. Was it one bill?
          </T>
          <Button title="Add as one expense" onPress={add} style={{ marginTop: space.sm }} accessibilityLabel={`Add ${title}, ${formatMoney(total, 'INR')}, as one expense`} />
          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.xs }}>
            {apart}
            <Button title="Already added?" variant="ghost" onPress={find} style={{ flex: 1, ...TIGHT }} accessibilityLabel={`Find these ${n} payments in Hisaab`} />
          </View>
        </>
      )}
    </Card>
  );
}

function DraftCard({ d, match, hint }: { d: DraftListItem; match?: Match<HisaabEntry>; hint?: SettleWith }) {
  const credit = d.direction === 'credit';
  const title = payeeWords(d);
  const meta = [prettyDate(d.occurredOn), d.account ? `A/c ••${d.account}` : null, sourceWords(d), d.reference ? `Ref ${d.reference}` : null].filter(Boolean);
  const amount = minorToDecimalString(d.amountMinor, d.currency);

  const addExpense = () => router.push({ pathname: '/expense/new', params: newExpense([d]) });
  const addIncome = () =>
    router.push({
      pathname: '/income/new',
      params: compact({ amount, description: d.merchant ?? '', receivedOn: d.occurredOn, categoryId: d.suggestedCategoryId, draftId: d.id }),
    });
  const find = () => router.push({ pathname: '/match', params: { draftId: d.id } });
  const link = (e: HisaabEntry) => {
    const { db, me } = getDb();
    linkDrafts(db, [{ draftId: d.id, entryId: e.id }]);
    sayLinked(db, me, [d.id], e);
  };
  const settle = (w: SettleWith) =>
    router.push({ pathname: '/settle', params: { groupId: w.groupId, from: w.from, to: w.to, amount: String(w.debtMinor), currency: 'INR', draftId: d.id } });

  return (
    <Card style={{ marginBottom: space.md }}>
      <CardHead title={title} meta={meta.join(' · ')} minor={d.amountMinor} d={d} />

      {match ? (
        <>
          <Suggested ask={match.rest ? 'Is it the rest of this one, already in Hisaab?' : 'Is it this one, already in Hisaab?'} bank={d} match={match} />
          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
            <Button title="Yes, link it" onPress={() => link(match.entry)} style={{ flex: 1 }} accessibilityLabel={`Yes, link ${title} to ${match.entry.title}`} />
            <Button title="Pick another" variant="secondary" onPress={find} accessibilityLabel={`Pick another entry for ${title}`} />
          </View>
          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.xs }}>
            <Button title="It’s new" variant="ghost" onPress={() => sayNotSame(getDb().db, [d.id], match.entry.id)} style={{ flex: 1 }} accessibilityLabel={`${title} is new, not ${match.entry.title}`} />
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
                <Button title="Add as income" onPress={addIncome} style={{ flex: 1, ...TIGHT }} accessibilityLabel={`Add ${title} as income`} />
                <Button title="Expense" variant="secondary" onPress={addExpense} style={{ paddingHorizontal: space.md }} accessibilityLabel={`Add ${title} as expense`} />
              </>
            ) : (
              <Button title="Add expense" onPress={addExpense} style={{ flex: 1 }} accessibilityLabel={`Add expense ${title}`} />
            )}
            <Button title="Dismiss" variant="ghost" onPress={() => dismiss([d])} style={{ paddingHorizontal: space.sm }} accessibilityLabel={`Dismiss ${title}`} />
          </View>
          {d.currency === 'INR' ? <Button title="Already added? Find it" variant="ghost" onPress={find} style={{ paddingVertical: 8, marginTop: space.xs }} accessibilityLabel={`Find ${title} in Hisaab`} /> : null}
        </>
      )}
    </Card>
  );
}

/** The entry it could be, and how that one differs from what the bank says (or what of it is still open). */
function Suggested({ ask, bank, match }: { ask: string; bank: { amountMinor: number; occurredOn: string }; match: Match<HisaabEntry> }) {
  const t = useTheme();
  const e = match.entry;
  return (
    <View style={{ marginTop: space.md, padding: space.md, borderRadius: t.radius.md, borderWidth: Math.max(1, t.rule), borderColor: t.inputBorder, gap: 2 }}>
      <T variant="small" muted>
        {ask}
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
      <T variant="small">{match.rest ? coveredWords({ entry: e, payments: [], openMinor: e.amountMinor - (e.linkedMinor ?? 0) }) : differenceWords(bank, e)}</T>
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
          <T muted>• A bill you paid in two or three goes is still one bill. Payments that add up to it are shown together, and if only a part is linked, Hisaab says what is still open. Open the bill to see its bank payments, or to take one off.</T>
          <T muted>• No message for a small payment? From January 2027 banks may leave out the text for payments of ₹500 or less, so it never comes in. {smsCaptureAvailable ? 'Auto-capture can still pick it up from your payment app’s notification.' : 'Add that one by hand.'}</T>
          <T muted>• Paste works on every phone. Messages are read on the phone. Hisaab keeps what it reads from one, like the amount and who was paid, but never its words.</T>
          <T muted>• On Android, turn on Auto-capture (You & settings → Auto-capture payments) to pick up payment notifications from Google Pay, PhonePe, bank apps and bank SMS automatically, without SMS permission. iOS doesn’t allow this, so paste stays the way there.</T>
          <T muted>• Food and grocery orders (Swiggy, Zomato, Zepto, Blinkit…) show up through your bank or UPI SMS. We deliberately don’t ask for your logins to those apps: that would mean holding your session tokens.</T>
          <T muted>• OTPs, offers, bill-due reminders and balance alerts are ignored. The same transaction is never imported twice.</T>
          <T muted>• Add Rules to file merchants into the right category or group automatically.</T>
        </View>
      </Fold>
    </View>
  );
}
