/**
 * Bills: everything that turns into expenses without typing.
 *  - Inbox: transactions detected from bank SMS, notifications and shared receipts, plus
 *    "remind me" recurring bills, waiting for one-tap confirm (features/bills/Inbox.tsx).
 *  - Recurring: rent, subscriptions, salary… auto-added or reminded.
 *  - Rules: "merchant contains X → category / group".
 * All free, all on-device.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { getDb } from '../../db/client';
import { listCategories } from '../../db/repo/categories';
import { countPendingDrafts } from '../../db/repo/drafts';
import { listGroups } from '../../db/repo/groups';
import { deleteRecurring, listRecurring, pauseRecurring, resumeRecurring, setRecurringMode, type RecurringListItem } from '../../db/repo/recurring';
import { deleteRule, listRules, saveRule, setRuleEnabled } from '../../db/repo/rules';
import type { Category, Group, Rule } from '../../db/schema';
import { formatMoney } from '../../domain/money';
import { describeRecurrence } from '../../domain/recurring';
import { useDbQuery } from '../../hooks/useDbQuery';
import { prettyDate, todayIso } from '../../lib/dates';
import { Button, Card, Chip, Empty, Field, Labelled, PageHeader, Screen, SectionHeader, T } from '../../ui/components';
import { confirmAction } from '../../ui/confirm';
import { Segmented } from '../../ui/Segmented';
import { Inbox, NoticeBar } from '../../features/bills/Inbox';
import { font, space, useTheme } from '../../ui/theme';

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
    <View style={{ flex: 1 }}>
      <Screen header={<PageHeader title="Bills" />}>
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
      {tab === 'inbox' ? <NoticeBar /> : null}
    </View>
  );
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
  const sub = [describeRecurrence(rule), status, group ? group.name : income ? 'Income' : 'Personal'].join(' · ');
  const db = () => getDb().db;
  return (
    <Card style={{ marginBottom: space.md, opacity: item.paused || item.finished ? 0.7 : 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <Labelled style={{ fontSize: 24 }} text={category?.icon ?? (income ? '💰' : '🔁')} />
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
  const target = [category?.name, group?.name].filter(Boolean).join(' · ');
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
