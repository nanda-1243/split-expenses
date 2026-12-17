import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { formatMoney } from '../domain/money';
import { font, radius, space, useTheme } from './theme';

export function Screen({
  children,
  scroll = true,
  edges = ['top'],
  padded = true,
}: {
  children: ReactNode;
  scroll?: boolean;
  edges?: Edge[];
  padded?: boolean;
}) {
  const t = useTheme();
  const inner = padded ? { padding: space.lg, paddingBottom: 120 } : undefined;
  return (
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: t.bg }}>
      {scroll ? (
        <ScrollView contentContainerStyle={inner} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      ) : (
        <View style={[{ flex: 1 }, inner]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const t = useTheme();
  return (
    <View style={[{ backgroundColor: t.card, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, padding: space.lg }, style]}>
      {children}
    </View>
  );
}

export function T({
  children,
  variant = 'body',
  muted,
  color,
  style,
  numberOfLines,
}: {
  children: ReactNode;
  variant?: keyof typeof font;
  muted?: boolean;
  color?: string;
  style?: TextStyle;
  numberOfLines?: number;
}) {
  const t = useTheme();
  return (
    <Text numberOfLines={numberOfLines} style={[font[variant] as TextStyle, { color: color ?? (muted ? t.textMuted : t.text) }, style]}>
      {children}
    </Text>
  );
}

export function SectionHeader({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.xl, marginBottom: space.sm }}>
      <T variant="caption" muted>
        {title.toUpperCase()}
      </T>
      {right}
    </View>
  );
}

/** Signed amount from my perspective: + is owed to me (green), - I owe (red). */
export function Money({
  minor,
  currency,
  variant = 'h3',
  signed,
  colored = true,
}: {
  minor: number;
  currency: string;
  variant?: keyof typeof font;
  signed?: boolean;
  colored?: boolean;
}) {
  const t = useTheme();
  const color = !colored ? undefined : minor > 0 ? t.owed : minor < 0 ? t.owe : t.settled;
  const value = signed ? minor : Math.abs(minor);
  return (
    <T variant={variant} color={color} style={font.money}>
      {formatMoney(value, currency, { showSign: signed })}
    </T>
  );
}

export function Avatar({ name, size = 36, color }: { name: string; size?: number; color?: string }) {
  const t = useTheme();
  const initials = name
    .split(/\s+/)
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color ?? t.chipActive, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: t.text, fontWeight: '700', fontSize: size * 0.38 }}>{initials || '?'}</Text>
    </View>
  );
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  disabled,
  loading,
  style,
  accessibilityLabel,
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  disabled?: boolean;
  loading?: boolean;
  style?: ViewStyle;
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  const bg = { primary: t.primary, secondary: t.chip, danger: t.danger, ghost: 'transparent' }[variant];
  const fg = { primary: t.primaryText, secondary: t.text, danger: '#fff', ghost: t.primary }[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        { backgroundColor: bg, borderRadius: radius.md, paddingVertical: 14, paddingHorizontal: space.lg, alignItems: 'center', opacity: disabled ? 0.45 : pressed ? 0.8 : 1 },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : <Text style={{ color: fg, fontWeight: '600', fontSize: 16 }}>{title}</Text>}
    </Pressable>
  );
}

export function Chip({ label, active, onPress, style }: { label: string; active?: boolean; onPress?: () => void; style?: ViewStyle }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      onPress={onPress}
      style={[
        {
          paddingVertical: 8,
          paddingHorizontal: 14,
          borderRadius: radius.pill,
          backgroundColor: active ? t.chipActive : t.chip,
          borderWidth: 1,
          borderColor: active ? t.primary : 'transparent',
          marginRight: space.sm,
          marginBottom: space.sm,
        },
        style,
      ]}
    >
      <Text style={{ color: t.text, fontWeight: active ? '600' : '400' }}>{label}</Text>
    </Pressable>
  );
}

export function Row({
  left,
  title,
  subtitle,
  right,
  onPress,
  accessibilityLabel,
}: {
  left?: ReactNode;
  title: string;
  subtitle?: string;
  right?: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  const rowStyle: ViewStyle = { flexDirection: 'row', alignItems: 'center', paddingVertical: space.md, gap: space.md };
  const content = (
    <>
      {left}
      <View style={{ flex: 1 }}>
        <T variant="h3" numberOfLines={1}>
          {title}
        </T>
        {subtitle ? (
          <T variant="small" muted numberOfLines={1}>
            {subtitle}
          </T>
        ) : null}
      </View>
      {right}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: StyleSheet.hairlineWidth, backgroundColor: t.border }} />
    </>
  );
  // A non-tappable row must not be a disabled Pressable: that marks nested
  // buttons (e.g. "Settle") as aria-disabled for screen readers.
  if (!onPress) {
    return (
      <View style={rowStyle} accessibilityLabel={accessibilityLabel}>
        {content}
      </View>
    );
  }
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel} style={({ pressed }) => [rowStyle, { opacity: pressed ? 0.6 : 1 }]}>
      {content}
    </Pressable>
  );
}

export function Field(props: TextInputProps & { label?: string }) {
  const t = useTheme();
  const { label, style, ...rest } = props;
  return (
    <View style={{ marginBottom: space.md }}>
      {label ? (
        <T variant="small" muted style={{ marginBottom: 4 }}>
          {label}
        </T>
      ) : null}
      <TextInput
        placeholderTextColor={t.textMuted}
        style={[{ backgroundColor: t.card, color: t.text, borderWidth: 1, borderColor: t.border, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: 12, fontSize: 16 }, style]}
        {...rest}
      />
    </View>
  );
}

export function Empty({ emoji, title, body, action }: { emoji: string; title: string; body?: string; action?: ReactNode }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: space.xxl, gap: space.sm }}>
      <Text style={{ fontSize: 44 }}>{emoji}</Text>
      <T variant="h3">{title}</T>
      {body ? (
        <T muted style={{ textAlign: 'center' }}>
          {body}
        </T>
      ) : null}
      {action}
    </View>
  );
}

/** "owes you ₹500" / "you owe ₹500" / "settled up". Direction is in words, not just color. */
export function balancePhrase(minor: number, currency: string): string {
  if (minor > 0) return `owes you ${formatMoney(minor, currency)}`;
  if (minor < 0) return `you owe ${formatMoney(-minor, currency)}`;
  return 'settled up';
}
