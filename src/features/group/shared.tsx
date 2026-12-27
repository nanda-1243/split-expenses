import { format, parseISO } from 'date-fns';
import { Alert, Platform, Pressable, Text, View, type ViewStyle } from 'react-native';
import type { Group, Person } from '../../db/schema';
import { formatMoney } from '../../domain/money';
import { Icon } from '../../ui/Icon';
import { space, useTheme } from '../../ui/theme';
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
/** "20 – 26 Dec 2026", "28 Dec 2026 – 3 Jan 2027": nothing said twice. */
export function tripDates(start: string, end: string | null): string {
  const [a, b] = [parseISO(start), parseISO(end ?? start)];
  if (!end || end === start) return format(a, 'd MMM yyyy');
  const from = start.slice(0, 7) === end.slice(0, 7) ? 'd' : start.slice(0, 4) === end.slice(0, 4) ? 'd MMM' : 'd MMM yyyy';
  return `${format(a, from)} – ${format(b, 'd MMM yyyy')}`;
}

/** Thin horizontal bar (0..1) for category/day breakdowns. */
export function Bar({ ratio, color, style }: { ratio: number; color?: string; style?: ViewStyle }) {
  const t = useTheme();
  const pct = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  return (
    <View style={[{ height: 8, borderRadius: t.radius.pill, backgroundColor: t.chip, overflow: 'hidden' }, style]}>
      <View style={{ width: `${pct * 100}%`, height: '100%', borderRadius: t.radius.pill, backgroundColor: color ?? t.primary }} />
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
        backgroundColor: tone === 'secondary' ? 'transparent' : bg,
        borderRadius: t.radius.md,
        paddingVertical: 8,
        paddingHorizontal: space.md,
        opacity: pressed ? 0.75 : 1,
        borderWidth: tone === 'primary' ? 0 : t.look === 'station' ? 2 : 1,
        borderColor: tone === 'danger' ? t.danger : t.inputBorder,
      })}
    >
      <Text style={{ color: fg, fontFamily: t.face.semibold, fontSize: 14.5 }}>{title}</Text>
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
        {checked ? <Icon name="check" size={15} bold color={t.primaryText} /> : null}
      </View>
      <Text style={{ color: checked ? t.textMuted : t.text, fontFamily: t.face.regular, fontSize: 16, textDecorationLine: checked ? 'line-through' : 'none', flex: 1 }}>{label}</Text>
    </Pressable>
  );
}
