import { format, parseISO } from 'date-fns';
import { Alert, Platform, Pressable, Text, View, type ViewStyle } from 'react-native';
import type { Group, Person } from '../../db/schema';
import { formatMoney } from '../../domain/money';
import { radius, space, useTheme } from '../../ui/theme';
import { hapticSelection } from '../../lib/haptics';

/** Everything the group tabs share, loaded once by the group screen. */
export interface GroupCtx {
  group: Group;
  me: string;
  /** Current members (alphabetical). */
  members: Person[];
  /** Everyone, including removed members who still appear in history. */
  people: Map<string, Person>;
  /** "You" for me, display name otherwise. */
  name: (personId: string) => string;
}

/** Cross-platform confirm: Alert on native, window.confirm on web (RN-web's Alert is a no-op). */
export function confirmAction(title: string, message: string, confirmLabel: string, onConfirm: () => void) {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.confirm(`${title}\n\n${message}`)) onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: confirmLabel, style: 'destructive', onPress: onConfirm },
  ]);
}

/** "pays" vs "pay" so "You pay Asha" and "Ravi pays you" both read naturally. */
export function debtSentence(fromName: string, toName: string, fromIsMe: boolean, toIsMe: boolean) {
  return `${fromIsMe ? 'You' : fromName} ${fromIsMe ? 'pay' : 'pays'} ${toIsMe ? 'you' : toName}`;
}

/** Signed per-person balance in words: "gets back ₹500" / "owes ₹500" / "settled up". */
export function memberBalancePhrase(minor: number, currency: string, isMe: boolean): string {
  if (minor > 0) return `${isMe ? 'get' : 'gets'} back ${formatMoney(minor, currency)}`;
  if (minor < 0) return `${isMe ? 'owe' : 'owes'} ${formatMoney(-minor, currency)}`;
  return 'settled up';
}

export const dayLabel = (iso: string) => format(parseISO(iso), 'EEE, d MMM');
export const shortDate = (iso: string) => format(parseISO(iso), 'd MMM yyyy');

/** Thin horizontal bar (0..1) for category/day breakdowns. */
export function Bar({ ratio, color, style }: { ratio: number; color?: string; style?: ViewStyle }) {
  const t = useTheme();
  const pct = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  return (
    <View style={[{ height: 8, borderRadius: radius.pill, backgroundColor: t.chip, overflow: 'hidden' }, style]}>
      <View style={{ width: `${pct * 100}%`, height: '100%', borderRadius: radius.pill, backgroundColor: color ?? t.primary }} />
    </View>
  );
}

/** Compact pill button for in-row actions (Remind, Remove, …). */
export function SmallButton({
  title,
  onPress,
  tone = 'secondary',
  accessibilityLabel,
}: {
  title: string;
  onPress: () => void;
  tone?: 'primary' | 'secondary' | 'danger';
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  const bg = { primary: t.primary, secondary: t.chip, danger: 'transparent' }[tone];
  const fg = { primary: t.primaryText, secondary: t.text, danger: t.danger }[tone];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => ({
        backgroundColor: bg,
        borderRadius: radius.md,
        paddingVertical: 8,
        paddingHorizontal: space.md,
        opacity: pressed ? 0.75 : 1,
        borderWidth: tone === 'danger' ? 1 : 0,
        borderColor: t.danger,
      })}
    >
      <Text style={{ color: fg, fontWeight: '600', fontSize: 14 }}>{title}</Text>
    </Pressable>
  );
}

/** Checkbox row used by the trip checklist. */
export function CheckRow({ label, checked, onToggle }: { label: string; checked: boolean; onToggle: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      onPress={() => {
        hapticSelection();
        onToggle();
      }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, minHeight: 44 }}
    >
      <View
        style={{
          width: 22,
          height: 22,
          borderRadius: 6,
          borderWidth: 2,
          borderColor: checked ? t.primary : t.inputBorder,
          backgroundColor: checked ? t.primary : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {checked ? <Text style={{ color: t.primaryText, fontWeight: '800', fontSize: 13 }}>✓</Text> : null}
      </View>
      <Text style={{ color: checked ? t.textMuted : t.text, fontSize: 15, textDecorationLine: checked ? 'line-through' : 'none', flex: 1 }}>{label}</Text>
    </Pressable>
  );
}
