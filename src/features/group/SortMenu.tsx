/**
 * "Sort: Newest first ▾" above the group's list. By date or amount is this phone's own choice; the custom
 * order is dragged into place on /group/order and shared with the group.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { getDb } from '../../db/client';
import { removeExpenseOrder, setSortChoice } from '../../db/repo/expenseOrder';
import type { SortBy } from '../../domain/expenseOrder';
import { hapticSelection } from '../../lib/haptics';
import { Button, T } from '../../ui/components';
import { Icon } from '../../ui/Icon';
import { RadioRow } from '../../ui/RadioRow';
import { space, useTheme } from '../../ui/theme';
import { confirmAction } from './shared';

const LABELS: Record<SortBy, string> = { newest: 'Newest first', oldest: 'Oldest first', amount: 'Biggest amount first', custom: 'Custom order' };

export function SortMenu({ groupId, sort, saved, shared }: { groupId: string; sort: SortBy; saved: boolean; shared: boolean }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const pick = (by: SortBy) => {
    hapticSelection();
    setSortChoice(getDb().db, groupId, by);
    setOpen(false);
  };
  const choices: SortBy[] = ['newest', 'oldest', 'amount', ...(saved ? (['custom'] as const) : [])];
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
            {choices.map((by) => (
              <RadioRow
                key={by}
                label={LABELS[by]}
                hint={by === 'custom' ? `Dragged into place${shared ? '. Everyone in the group sees it' : ''}` : undefined}
                checked={by === sort}
                onPress={() => pick(by)}
              />
            ))}
          </View>
          <Button
            title={saved ? 'Change the custom order' : 'Drag into your own order'}
            variant="secondary"
            onPress={() => {
              setOpen(false);
              router.push({ pathname: '/group/order', params: { id: groupId, sort: saved ? 'custom' : sort } });
            }}
          />
          {saved ? (
            <Button
              title="Remove the custom order"
              variant="ghost"
              onPress={() =>
                confirmAction('Remove the custom order?', `The list goes back to newest first${shared ? ' for everyone in the group' : ''}. No expense is deleted or changed.`, 'Remove', () => {
                  removeExpenseOrder(getDb().db, groupId);
                  setOpen(false);
                })
              }
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
