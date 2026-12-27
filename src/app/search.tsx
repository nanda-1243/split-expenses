/**
 * Expense search: free, offline, natural language. "paid by asha last month",
 * "food > 500", "uber this week". The parsed filters are shown as chips under
 * the box, so the user can see exactly how the query was understood.
 *
 * Params (all optional): q, groupId, categoryId, from, to. Insights
 * drill-down and the group screen use them to open a pre-filtered search.
 */
import { format, parseISO } from 'date-fns';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { searchExpenses } from '../db/queries/search';
import { listCategories } from '../db/repo/categories';
import { getGroup, listGroupMembers } from '../db/repo/groups';
import { listPeople } from '../db/repo/people';
import { formatMoney } from '../domain/money';
import { isEmptySearch, parseSearchQuery } from '../domain/search';
import { useDbQuery } from '../hooks/useDbQuery';
import { todayIso } from '../lib/dates';
import { Card, Chip, Empty, Labelled, Row, Screen, T } from '../ui/components';
import { font, space, useTheme } from '../ui/theme';

const SUGGESTIONS = ['paid by me this month', 'food last month', '> 1000', 'uber this week', 'rent this year', 'under 200 yesterday'];

const str = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;

export default function Search() {
  const t = useTheme();
  const params = useLocalSearchParams<{ q?: string; groupId?: string; categoryId?: string; from?: string; to?: string }>();
  const [q, setQ] = useState(() => str(params.q) ?? '');
  // Filters passed in by the caller (drill-down). Each can be cleared.
  const [scope, setScope] = useState(() => ({
    groupId: str(params.groupId) ?? null,
    categoryId: str(params.categoryId) ?? null,
    from: str(params.from) ?? null,
    to: str(params.to) ?? null,
  }));

  const d = useDbQuery(
    (db, me) => {
      const categories = listCategories(db, 'expense');
      const group = scope.groupId ? getGroup(db, scope.groupId) : undefined;
      const people = (scope.groupId ? listGroupMembers(db, scope.groupId) : listPeople(db)).map((p) => ({ id: p.id, name: p.displayName }));
      const parsed = parseSearchQuery(q, { today: todayIso(), people, categories: categories.map((c) => ({ id: c.id, name: c.name })), selfId: me });
      const filters = {
        ...parsed,
        categoryIds: parsed.categoryIds.length ? parsed.categoryIds : scope.categoryId ? [scope.categoryId] : [],
        from: parsed.from ?? scope.from,
        to: parsed.to ?? scope.to,
      };
      const active = !isEmptySearch(filters) || !!scope.groupId;
      const results = active ? searchExpenses(db, filters, { groupId: scope.groupId ?? undefined, limit: 200 }) : [];
      return {
        parsed,
        group,
        scopeCategory: scope.categoryId ? categories.find((c) => c.id === scope.categoryId) : undefined,
        active,
        results,
      };
    },
    [q, scope.groupId, scope.categoryId, scope.from, scope.to],
  );

  const currencies = new Set(d.results.map((r) => r.currency));
  const single = currencies.size === 1 ? [...currencies][0] : null;
  const total = d.results.reduce((a, r) => a + r.amountMinor, 0);
  const myShare = d.results.reduce((a, r) => a + r.myShareMinor, 0);
  const scopeDates = scope.from || scope.to ? `${scope.from ? format(parseISO(scope.from), 'd MMM') : '…'} – ${scope.to ? format(parseISO(scope.to), 'd MMM yyyy') : '…'}` : null;

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: d.group ? `Search · ${d.group.name}` : 'Search' }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: t.card, borderWidth: 1, borderColor: t.inputBorder, borderRadius: t.radius.md, paddingHorizontal: space.md }}>
        <Labelled muted text="🔍" />
        <TextInput
          accessibilityLabel="Search expenses"
          value={q}
          onChangeText={setQ}
          placeholder="Try “paid by Asha last month”"
          placeholderTextColor={t.textMuted}
          autoFocus={!params.categoryId && !params.groupId}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          style={{ flex: 1, color: t.text, fontFamily: t.face.regular, fontSize: 16.5, paddingVertical: 12, paddingHorizontal: space.sm }}
        />
        {q ? (
          <Pressable onPress={() => setQ('')} accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={10}>
            <Labelled muted text="✕" />
          </Pressable>
        ) : null}
      </View>

      {/* How the query was understood + clearable caller filters */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: space.sm }} accessibilityLabel={`Filters: ${d.parsed.chips.join(', ') || 'none'}`}>
        {d.group ? <Chip label={`👥 ${d.group.name}  ✕`} active onPress={() => setScope({ ...scope, groupId: null })} /> : null}
        {d.scopeCategory && !d.parsed.categoryIds.length ? (
          <Chip label={`${d.scopeCategory.icon} ${d.scopeCategory.name}  ✕`} active onPress={() => setScope({ ...scope, categoryId: null })} />
        ) : null}
        {scopeDates && !d.parsed.from ? <Chip label={`📅 ${scopeDates}  ✕`} active onPress={() => setScope({ ...scope, from: null, to: null })} /> : null}
        {d.parsed.chips.map((c) => (
          <Chip key={c} label={c} active />
        ))}
      </View>

      {!d.active ? (
        <>
          <T variant="caption" muted style={{ marginTop: space.lg, marginBottom: space.sm }}>
            TRY
          </T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {SUGGESTIONS.map((s) => (
              <Chip key={s} label={s} onPress={() => setQ(s)} />
            ))}
          </View>
          <T variant="small" muted style={{ marginTop: space.md }}>
            Combine a person (“paid by …”), a time (“today”, “last week”, “in March”), an amount (“&gt; 500”, “under 2k”), a category and any words. Search is free and unlimited.
          </T>
        </>
      ) : d.results.length === 0 ? (
        <Empty emoji="🔎" title="No matching expenses" body="Try fewer words or a wider date range." />
      ) : (
        <>
          <T variant="small" muted style={{ marginTop: space.md, marginBottom: space.sm }}>
            {d.results.length}
            {d.results.length === 200 ? '+' : ''} expense{d.results.length === 1 ? '' : 's'}
            {single ? ` · total ${formatMoney(total, single)} · your share ${formatMoney(myShare, single)}` : ''}
          </T>
          <Card style={{ paddingVertical: 0 }}>
            {d.results.map((r) => (
                <Row
                  key={r.id}
                  left={<Labelled variant="h3" text={r.categoryIcon} />}
                  title={r.description}
                  subtitle={`${format(parseISO(r.spentOn), 'd MMM yyyy')} · ${r.groupName ?? 'Personal'}`}
                  onPress={() => router.push({ pathname: '/expense/new', params: { id: r.id } })}
                  accessibilityLabel={`${r.description}, ${formatMoney(r.amountMinor, r.currency)}, ${r.spentOn}`}
                  right={
                    <View style={{ alignItems: 'flex-end' }}>
                      <T style={font.money}>{formatMoney(r.amountMinor, r.currency)}</T>
                      {r.groupId ? (
                        <T variant="small" color={r.myNetMinor > 0 ? t.owed : r.myNetMinor < 0 ? t.owe : t.textMuted} style={font.money}>
                          {r.myNetMinor > 0 ? `${r.amountMinor < 0 ? 'you get' : 'you lent'} ${formatMoney(r.myNetMinor, r.currency)}` : r.myNetMinor < 0 ? `${r.amountMinor < 0 ? 'you owe' : 'you borrowed'} ${formatMoney(-r.myNetMinor, r.currency)}` : r.myShareMinor !== 0 ? `your share ${formatMoney(r.myShareMinor, r.currency)}` : 'not involved'}
                        </T>
                      ) : null}
                    </View>
                  }
                />
              ))}
          </Card>
        </>
      )}
    </Screen>
  );
}
