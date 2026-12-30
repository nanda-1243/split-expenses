/** "Sort: Newest first ▾" above the group's list: this phone's own choice, and the way to "Fix timeline". */
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { getDb } from '../../db/client';
import { setSortChoice } from '../../db/repo/sortChoice';
import type { SortBy } from '../../domain/expenseOrder';
import { hapticSelection } from '../../lib/haptics';
import { Button, T } from '../../ui/components';
import { Icon } from '../../ui/Icon';
import { RadioRow } from '../../ui/RadioRow';
import { space, useTheme } from '../../ui/theme';

const LABELS: Record<SortBy, string> = { newest: 'Newest first', oldest: 'Oldest first', amount: 'Biggest amount first' };

export function SortMenu({ groupId, sort }: { groupId: string; sort: SortBy }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const pick = (by: SortBy) => {
    hapticSelection();
    setSortChoice(getDb().db, groupId, by);
    setOpen(false);
  };
  return (
    <View style={{ marginBottom: space.sm }}>
      <Pressable
        onPress={() => setOpen(!open)}
        accessibilityRole="button"
        accessibilityLabel={`Sort, ${LABELS[sort]}`}
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, minHeight: 44, opacity: pressed ? 0.6 : 1 })}
      >
        <T muted style={{ flexShrink: 1 }}>
          Sort: <T color={t.primary}>{LABELS[sort]}</T>
        </T>
        <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
          <Icon name="caret-down" size={16} color={t.primary} />
        </View>
      </Pressable>
      {open ? (
        <View style={{ gap: space.sm, paddingBottom: space.sm }}>
          <View accessibilityRole="radiogroup" accessibilityLabel="Sort by" style={{ gap: space.sm }}>
            {(Object.keys(LABELS) as SortBy[]).map((by) => (
              <RadioRow key={by} label={LABELS[by]} checked={by === sort} onPress={() => pick(by)} />
            ))}
          </View>
          <Button
            title="Fix timeline"
            variant="secondary"
            onPress={() => {
              setOpen(false);
              router.push({ pathname: '/group/fix-timeline', params: { id: groupId } });
            }}
          />
          <T variant="small" muted>
            Dates or times wrong? Drag the entries into the order they happened, and Hisaab sets their dates and times.
          </T>
        </View>
      ) : null}
    </View>
  );
}
