/** What every form of the Home header needs: the facts in words, the two buttons, and "See all". */
import { router } from 'expo-router';
import { Pressable } from 'react-native';
import { formatMoney } from '../../domain/money';
import { IconButton, T } from '../../ui/components';
import { useTheme } from '../../ui/theme';

export interface FriendLine {
  personId: string;
  name: string;
  /** + they owe me, - I owe them, in `currency`. */
  minor: number;
  currency: string;
  /** Balances in other currencies, not shown on this line. */
  more: number;
  /** Where most of it comes from. */
  groupId: string | null;
  groupName: string | null;
}

export interface StandingData {
  totals: { currency: string; owedToMe: number; iOwe: number }[];
  friends: FriendLine[];
}

export const MAX_LINES = 5;
/** Whole rupees where there's no room for paise ("₹2,590"). */
export const short = (minor: number, currency: string) => formatMoney(Math.abs(minor), currency, minor % 100 === 0 ? { compact: true } : undefined);

/** For the narrow rows of people: whole rupees only. The exact amount is one tap away. */
export const round = (minor: number, currency: string) => formatMoney(Math.abs(minor), currency, { compact: true });

export function headline(d: StandingData) {
  const main = d.totals[0];
  const net = main ? main.owedToMe - main.iOwe : 0;
  return {
    main,
    net,
    title: !main ? 'With everyone' : net >= 0 ? 'You will get back' : 'You have to give',
    amount: main ? short(net, main.currency) : 'All settled',
    others: d.totals.slice(1).map((c) => `${c.owedToMe - c.iOwe >= 0 ? 'and get' : 'and give'} ${short(c.owedToMe - c.iOwe, c.currency)}`),
  };
}

export const open = (f: FriendLine) => () => (f.groupId ? router.push(`/group/${f.groupId}`) : router.push('/balances'));

export function Tools() {
  const t = useTheme();
  return (
    <>
      <IconButton icon="magnifying-glass" label="Search" color={t.headerText} onPress={() => router.push('/search')} />
      <IconButton icon="gear" label="Settings" color={t.headerText} onPress={() => router.push('/settings')} />
    </>
  );
}

export function SeeAll({ count, color }: { count: number; color?: string }) {
  const t = useTheme();
  if (count <= MAX_LINES) return null;
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push('/balances')} style={{ minHeight: 44, justifyContent: 'center' }}>
      <T color={color ?? t.primary}>See all {count} balances</T>
    </Pressable>
  );
}
