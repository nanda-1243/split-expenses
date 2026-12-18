/**
 * Bills: everything that turns into expenses without typing.
 *  - Inbox: transactions detected from pasted bank SMS (and, from M4, read
 *    on-device) plus "remind me" recurring bills, waiting for one-tap confirm.
 *  - Recurring: rent, subscriptions, salary… auto-added or reminded.
 *  - Rules: "merchant contains X → category / group".
 * All free, all on-device.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { getDb } from '../../db/client';
import { listCategories } from '../../db/repo/categories';
import { countPendingDrafts, dismissDraft, ingestSmsText, listDrafts, restoreDraft, type DraftListItem } from '../../db/repo/drafts';
import { listGroups } from '../../db/repo/groups';
import { deleteRecurring, listRecurring, pauseRecurring, resumeRecurring, setRecurringMode, type RecurringListItem } from '../../db/repo/recurring';
import { deleteRule, listRules, saveRule, setRuleEnabled } from '../../db/repo/rules';
import type { Category, Group, Rule } from '../../db/schema';
import { formatMoney, minorToDecimalString } from '../../domain/money';
import { describeRecurrence } from '../../domain/recurring';
import { useDbQuery } from '../../hooks/useDbQuery';
import { prettyDate, todayIso } from '../../lib/dates';
import { Button, Card, Chip, Empty, Field, Screen, SectionHeader, T } from '../../ui/components';
import { confirmAction } from '../../ui/confirm';
import { Segmented } from '../../ui/Segmented';
import { AutocaptureBanner } from '../../features/autocapture/AutocaptureBanner';
import { font, radius, space, useTheme } from '../../ui/theme';

type Tab = 'inbox' | 'recurring' | 'rules';
const TABS: readonly Tab[] = ['inbox', 'recurring', 'rules'];
const asTab = (v: string | string[] | undefined): Tab | null => {
  const s = Array.isArray(v) ? v[0] : v;
  return TABS.includes(s as Tab) ? (s as Tab) : null;
};

export default function Bills() {
  // /bills?tab=recurring (e.g. Home's quick action) picks the segment. The tab
  // screen stays mounted, so a NEW param must win too: adjust state during
  // render when the param changes (React's "derived state" pattern, no effect).
  const param = asTab(useLocalSearchParams<{ tab?: string }>().tab);
  const [sel, setSel] = useState<{ param: Tab | null; tab: Tab }>(() => ({ param, tab: param ?? 'inbox' }));
  if (sel.param !== param) setSel({ param, tab: param ?? sel.tab });
  const tab = sel.tab;
  const setTab = (next: Tab) => setSel((prev) => ({ ...prev, tab: next }));
  const counts = useDbQuery((db) => ({ pending: countPendingDrafts(db), recurring: listRecurring(db).filter((r) => !r.finished).length }));
  return (
    <Screen>
      <T variant="h1" header>Bills</T>
      <T muted style={{ marginBottom: space.lg }}>
        Detected transactions, repeating bills and auto-categorizing rules.
      </T>
      <Segmented<Tab>
        value={tab}
        onChange={setTab}
        options={[
          { key: 'inbox', label: 'Inbox', badge: counts.pending },
          { key: 'recurring', label: 'Recurring', badge: counts.recurring },
          { key: 'rules', label: 'Rules' },
        ]}
        style={{ marginBottom: space.lg }}
      />
      {tab === 'inbox' ? <Inbox /> : tab === 'recurring' ? <Recurring /> : <Rules />}
    </Screen>
  );
}

// ---- Inbox ------------------------------------------------------------------

function Inbox() {
  const t = useTheme();
  const [paste, setPaste] = useState('');
  const [notice, setNotice] = useState<{ text: string; undoId?: string } | null>(null);
  const drafts = useDbQuery((db) => listDrafts(db));

  const ingest = () => {
    const r = ingestSmsText(getDb().db, paste, todayIso());
    const parts = [
      r.added ? `Found ${r.added} new transaction${r.added === 1 ? '' : 's'}` : 'No new transactions',
      r.duplicates ? `${r.duplicates} already in your inbox` : null,
      r.rejected ? `${r.rejected} skipped (OTPs, offers, reminders, balance alerts)` : null,
    ].filter(Boolean);
    setNotice({ text: parts.join(' · ') });
    if (r.added) setPaste('');
  };

  const dismiss = (d: DraftListItem) => {
    dismissDraft(getDb().db, d.id);
    setNotice({ text: `Dismissed ${formatMoney(d.amountMinor, d.currency)}${d.merchant ? ` · ${d.merchant}` : ''}`, undoId: d.id });
  };

  return (
    <View>
      <AutocaptureBanner />
      <Card>
        <T variant="h3">Paste bank SMS</T>
        <T variant="small" muted style={{ marginBottom: space.sm }}>
          Copy one or many transaction messages from your SMS app. We read amount, payee, date and UPI ref, on your phone only.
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
      </Card>

      {notice && (
        <View
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={{ flexDirection: 'row', alignItems: 'center', marginTop: space.md, padding: space.md, borderRadius: radius.md, backgroundColor: t.chipActive }}
        >
          <T style={{ flex: 1 }}>{notice.text}</T>
          {notice.undoId && (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                restoreDraft(getDb().db, notice.undoId!);
                setNotice(null);
              }}
            >
              <T variant="h3" color={t.primary}>
                Undo
              </T>
            </Pressable>
          )}
        </View>
      )}

      <SectionHeader title={`To review · ${drafts.length}`} />
      {drafts.length === 0 ? (
        <Empty emoji="📭" title="Inbox is clear" body="Paste bank SMS above, or set a recurring bill to “Remind me” and it will wait here on its due date." />
      ) : (
        drafts.map((d) => <DraftCard key={d.id} d={d} onDismiss={() => dismiss(d)} />)
      )}

      <HowItWorks />
    </View>
  );
}

function DraftCard({ d, onDismiss }: { d: DraftListItem; onDismiss: () => void }) {
  const t = useTheme();
  const credit = d.direction === 'credit';
  const title = d.merchant ?? (credit ? 'Money received' : 'Payment');
  const meta = [
    prettyDate(d.occurredOn),
    d.account ? `A/c ••${d.account}` : null,
    draftSourceLabel(d),
    d.reference ? `Ref ${d.reference}` : null,
  ].filter(Boolean);

  const amount = minorToDecimalString(d.amountMinor, d.currency);
  const addExpense = () =>
    router.push({
      pathname: '/expense/new',
      params: compact({
        amount,
        description: d.merchant ?? '',
        spentOn: d.occurredOn,
        categoryId: d.suggestedCategoryId,
        groupId: d.suggestedGroupId,
        draftId: d.id,
      }),
    });
  const addIncome = () =>
    router.push({
      pathname: '/income/new',
      params: compact({ amount, description: d.merchant ?? '', receivedOn: d.occurredOn, categoryId: d.suggestedCategoryId, draftId: d.id }),
    });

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
      {d.categoryName && (
        <View style={{ flexDirection: 'row', marginTop: space.sm }}>
          <Chip label={`${d.categoryIcon ?? ''} ${d.categoryName}`.trim()} />
        </View>
      )}
      <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.sm }}>
        {credit ? (
          <>
            <Button title="Add as income" onPress={addIncome} style={{ flex: 1 }} accessibilityLabel={`Add ${title} as income`} />
            <Button title="Expense" variant="secondary" onPress={addExpense} accessibilityLabel={`Add ${title} as expense`} />
          </>
        ) : (
          <Button title="Add expense" onPress={addExpense} style={{ flex: 1 }} accessibilityLabel={`Add expense ${title}`} />
        )}
        <Button title="Dismiss" variant="ghost" onPress={onDismiss} accessibilityLabel={`Dismiss ${title}`} />
      </View>
    </Card>
  );
}

function HowItWorks() {
  const [open, setOpen] = useState(false);
  const t = useTheme();
  return (
    <Card style={{ marginTop: space.lg }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <T variant="h3">How auto-import works</T>
        <T color={t.primary}>{open ? 'Hide' : 'Show'}</T>
      </Pressable>
      {open && (
        <View style={{ gap: space.sm, marginTop: space.sm }}>
          <T muted>• Paste works today on every phone. Messages are parsed on-device; the raw text never syncs and is scrubbed once you act on it.</T>
          <T muted>• On Android, turn on Auto-capture (You & settings → Auto-capture payments) to pick up payment notifications from Google Pay, PhonePe, bank apps and bank SMS automatically, without SMS permission. iOS doesn’t allow this, so paste stays the way there.</T>
          <T muted>• Food and grocery orders (Swiggy, Zomato, Zepto, Blinkit…) show up through your bank or UPI SMS. We deliberately don’t ask for your logins to those apps: that would mean holding your session tokens.</T>
          <T muted>• OTPs, offers, bill-due reminders and balance alerts are ignored. The same transaction is never imported twice.</T>
          <T muted>• Add Rules to file merchants into the right category or group automatically.</T>
        </View>
      )}
    </Card>
  );
}

/** Drop null/undefined/empty values so the editors receive only real params. */
function compact(o: Record<string, string | null | undefined>): Record<string, string> {
  return Object.fromEntries(Object.entries(o).filter((e): e is [string, string] => !!e[1]));
}

// ---- Recurring --------------------------------------------------------------

function Recurring() {
  const data = useDbQuery((db) => ({
    items: listRecurring(db),
    cats: new Map([...listCategories(db), ...listCategories(db, 'income')].map((c) => [c.id, c])),
    groups: new Map(listGroups(db, { includeDirect: true, includeArchived: true }).map((g) => [g.id, g])),
  }));
  return (
    <View>
      <Button title="+ New recurring expense" variant="secondary" onPress={() => router.push({ pathname: '/expense/new', params: { repeat: 'monthly' } })} />
      {data.items.length === 0 ? (
        <Empty emoji="🔁" title="Nothing repeating yet" body="Rent, subscriptions, SIPs or salary: choose Repeat when adding an expense or income, and it adds itself (or reminds you) on the due date." />
      ) : (
        <>
          <SectionHeader title="Recurring" />
          {data.items.map((item) => (
            <RecurringCard key={item.rule.id} item={item} category={item.categoryId ? data.cats.get(item.categoryId) : undefined} group={item.groupId ? data.groups.get(item.groupId) : undefined} />
          ))}
        </>
      )}
    </View>
  );
}

function RecurringCard({ item, category, group }: { item: RecurringListItem; category?: Category; group?: Group }) {
  const t = useTheme();
  const { rule } = item;
  const income = rule.kind === 'income';
  const status = item.finished ? 'Ended' : item.paused ? 'Paused' : `Next ${prettyDate(rule.nextRunOn)}`;
  const sub = [describeRecurrence(rule), status, group ? `${group.emoji ?? '👥'} ${group.name}` : income ? 'Income' : 'Personal'].join(' · ');
  const db = () => getDb().db;
  return (
    <Card style={{ marginBottom: space.md, opacity: item.paused || item.finished ? 0.7 : 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <T style={{ fontSize: 24 }}>{category?.icon ?? (income ? '💰' : '🔁')}</T>
        <View style={{ flex: 1 }}>
          <T variant="h3" numberOfLines={1}>
            {item.description}
          </T>
          <T variant="small" muted numberOfLines={2}>
            {sub}
          </T>
        </View>
        <T variant="h3" color={income ? t.owed : t.text} style={font.money}>
          {formatMoney(item.amountMinor, item.currency)}
        </T>
      </View>
      {!item.finished && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: space.sm }}>
          <Chip label="Auto-add" active={rule.mode === 'auto'} onPress={() => setRecurringMode(db(), rule.id, 'auto')} />
          <Chip label="Remind me" active={rule.mode === 'remind'} onPress={() => setRecurringMode(db(), rule.id, 'remind')} />
          <Chip
            label={item.paused ? '▶ Resume' : '⏸ Pause'}
            onPress={() => (item.paused ? resumeRecurring(db(), rule.id, todayIso()) : pauseRecurring(db(), rule.id))}
          />
          <Chip
            label="🗑 Stop"
            onPress={() =>
              confirmAction('Stop repeating?', `“${item.description}” won’t be added again. Entries already added stay.`, 'Stop', () => deleteRecurring(db(), rule.id))
            }
          />
        </View>
      )}
      {item.finished && (
        <View style={{ flexDirection: 'row', marginTop: space.sm }}>
          <Chip label="🗑 Remove" onPress={() => deleteRecurring(db(), rule.id)} />
        </View>
      )}
    </Card>
  );
}

// ---- Rules --------------------------------------------------------------------

function Rules() {
  const t = useTheme();
  const data = useDbQuery((db) => ({
    rules: listRules(db),
    cats: listCategories(db),
    groups: listGroups(db, { includeDirect: false }),
  }));
  const [pattern, setPattern] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [groupId, setGroupId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const add = () => {
    try {
      saveRule(getDb().db, { pattern, categoryId, groupId });
      setPattern('');
      setCategoryId(null);
      setGroupId(null);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the rule');
    }
  };
  const catById = new Map(data.cats.map((c) => [c.id, c]));
  const groupById = new Map(data.groups.map((g) => [g.id, g]));

  return (
    <View>
      <Card>
        <T variant="h3">New rule</T>
        <T variant="small" muted style={{ marginBottom: space.sm }}>
          When the payee or description contains this text, use the category and group below. Separate alternatives with |.
        </T>
        <Field accessibilityLabel="Rule text" placeholder="e.g. swiggy | zomato" value={pattern} onChangeText={setPattern} autoCapitalize="none" autoCorrect={false} />
        <T variant="caption" muted>
          CATEGORY
        </T>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: space.xs }}>
          {data.cats.map((c) => (
            <Chip key={c.id} label={`${c.icon} ${c.name}`} active={categoryId === c.id} onPress={() => setCategoryId(categoryId === c.id ? null : c.id)} />
          ))}
        </ScrollView>
        {data.groups.length > 0 && (
          <>
            <T variant="caption" muted style={{ marginTop: space.sm }}>
              GROUP (OPTIONAL)
            </T>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: space.xs }}>
              <Chip label="None" active={!groupId} onPress={() => setGroupId(null)} />
              {data.groups.map((g) => (
                <Chip key={g.id} label={`${g.emoji ?? '👥'} ${g.name}`} active={groupId === g.id} onPress={() => setGroupId(g.id)} />
              ))}
            </ScrollView>
          </>
        )}
        {error && (
          <T color={t.danger} style={{ marginTop: space.sm }}>
            {error}
          </T>
        )}
        <Button title="Add rule" onPress={add} disabled={!pattern.trim() || (!categoryId && !groupId)} style={{ marginTop: space.md }} />
      </Card>

      <SectionHeader title={`Your rules · ${data.rules.length}`} />
      {data.rules.length === 0 ? (
        <Empty emoji="🪄" title="No rules yet" body="Without rules we still guess common merchants (Swiggy → Food, Uber → Transport). Rules win over guesses, top to bottom." />
      ) : (
        data.rules.map((r) => <RuleRow key={r.id} rule={r} category={r.categoryId ? catById.get(r.categoryId) : undefined} group={r.groupId ? groupById.get(r.groupId) : undefined} />)
      )}
    </View>
  );
}

function RuleRow({ rule, category, group }: { rule: Rule; category?: Category; group?: Group }) {
  const target = [category ? `${category.icon} ${category.name}` : null, group ? `${group.emoji ?? '👥'} ${group.name}` : null].filter(Boolean).join(' · ');
  return (
    <Card style={{ marginBottom: space.sm, opacity: rule.enabled ? 1 : 0.6 }}>
      <T variant="h3" numberOfLines={1}>
        “{rule.pattern}”
      </T>
      <T variant="small" muted>
        → {target || 'No target'}
      </T>
      <View style={{ flexDirection: 'row', marginTop: space.sm }}>
        <Chip label={rule.enabled ? 'On' : 'Off'} active={rule.enabled} onPress={() => setRuleEnabled(getDb().db, rule.id, !rule.enabled)} />
        <Chip label="🗑 Delete" onPress={() => confirmAction('Delete rule?', `“${rule.pattern}” will no longer categorize new entries.`, 'Delete', () => deleteRule(getDb().db, rule.id))} />
      </View>
    </Card>
  );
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
