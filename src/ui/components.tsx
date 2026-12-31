import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets, type Edge } from 'react-native-safe-area-context';
import { formatMoney } from '../domain/money';
import { hapticSelection } from '../lib/haptics';
import { moneyPhrase } from './a11y';
import { Stitches } from './Cloth';
import { DoubleRule } from './Rules';
import { iconFor, splitLeadingIcon } from './glyphs';
import { Icon, type IconName } from './Icon';
import { font, resolveWeight, space, useTheme, type Theme, type Variant } from './theme';

export { moneyPhrase };

export function Screen({
  children,
  scroll = true,
  edges = ['top'],
  padded = true,
  header,
  footer,
}: {
  children: ReactNode;
  scroll?: boolean;
  edges?: Edge[];
  padded?: boolean;
  /** Full-width page header (PageHeader and friends). It scrolls away; the status bar keeps its colour. */
  header?: ReactNode;
  /** Stays at the bottom, above the content (a page's main action). */
  footer?: ReactNode;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const inner = padded ? { padding: space.lg, paddingBottom: 120 } : undefined;
  return (
    <SafeAreaView edges={header ? edges.filter((e) => e !== 'top') : edges} style={{ flex: 1, backgroundColor: t.bg }}>
      {header ? <View style={{ height: insets.top, backgroundColor: t.header }} /> : null}
      {scroll ? (
        <ScrollView contentContainerStyle={header ? undefined : inner} keyboardShouldPersistTaps="handled">
          {header}
          {header ? <View style={inner}>{children}</View> : children}
        </ScrollView>
      ) : (
        <>
          {header}
          <View style={[{ flex: 1 }, inner]}>{children}</View>
        </>
      )}
      {footer ? (
        <View style={{ paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: Math.max(space.md, insets.bottom), backgroundColor: t.bg, borderTopWidth: t.look === 'silent' ? 0 : Math.max(1, t.rule), borderTopColor: t.border }}>{footer}</View>
      ) : null}
    </SafeAreaView>
  );
}

/** Title band of a main screen, with room for a couple of icon buttons. */
export function PageHeader({ title, right, children }: { title: string; right?: ReactNode; children?: ReactNode }) {
  const t = useTheme();
  const { band } = t.form;
  return (
    <View
      style={{
        backgroundColor: t.header,
        paddingHorizontal: band.x,
        paddingTop: band.top,
        paddingBottom: band.bottom,
        borderBottomWidth: band.line === 'board' ? 3 : 0,
        borderBottomColor: '#131313',
      }}
    >
      {t.look === 'bahi' ? <Stitches rings={2} inset={7} gap={7} /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44 }}>
        <T variant="h1" header color={t.headerText} style={{ flex: 1 }}>
          {title}
        </T>
        {right}
      </View>
      {children}
      {band.line === 'double' ? <DoubleRule style={{ position: 'absolute', left: band.x, right: band.x, bottom: 0 }} /> : null}
    </View>
  );
}

/** Icon-only button; 44 pt touch target. */
export function IconButton({ icon, label, onPress, color, size = 24 }: { icon: IconName; label: string; onPress: () => void; color?: string; size?: number }) {
  return (
    <Pressable onPress={() => onPress()} accessibilityRole="button" accessibilityLabel={label} hitSlop={4} style={({ pressed }) => ({ width: 42, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.55 : 1 })}>
      <Icon name={icon} size={size} color={color} />
    </Pressable>
  );
}

/**
 * A block of content. Lists (no vertical padding) sit straight on the page between rules; anything
 * else gets the look's own kind of block: a paper label, a signboard, a soft panel.
 */
export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const t = useTheme();
  const flat = StyleSheet.flatten(style) ?? {};
  const list = typeof flat.paddingVertical === 'number' && flat.paddingVertical <= space.sm;
  const block: ViewStyle = { backgroundColor: t.panel, borderRadius: t.radius.lg, borderWidth: t.form.block.line, borderColor: t.panelBorder, padding: space.lg };
  if (list && t.form.list === 'sheet')
    // The last row's rule is tucked under the sheet's own edge.
    return (
      <View style={[block, { paddingVertical: 0, paddingHorizontal: 14, overflow: 'hidden' }, style]}>
        <View style={{ marginBottom: -t.rule }}>{children}</View>
      </View>
    );
  return (
    <View style={[list ? { borderTopWidth: t.rule, borderTopColor: t.border } : block, style]}>
      {!list && t.form.block.inner ? <View style={{ position: 'absolute', top: 2, left: 2, right: 2, bottom: 2, borderWidth: 0.7, borderColor: t.panelBorder, opacity: 0.6, pointerEvents: 'none' }} /> : null}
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
  header,
  accessibilityLabel,
  accessibilityRole,
  accessibilityLiveRegion,
  fit,
}: {
  children: ReactNode;
  variant?: Variant;
  muted?: boolean;
  color?: string;
  style?: TextStyle;
  numberOfLines?: number;
  /** Announce as a heading (screen titles, section headers). */
  header?: boolean;
  accessibilityLabel?: string;
  accessibilityRole?: TextProps['accessibilityRole'];
  accessibilityLiveRegion?: TextProps['accessibilityLiveRegion'];
  /** Shrink to stay on one line (big amounts). */
  fit?: boolean;
}) {
  const t = useTheme();
  const { fontWeight, ...own } = StyleSheet.flatten(style) ?? {};
  const base = t.type[variant];
  const face = resolveWeight(t, fontWeight);
  return (
    <Text
      numberOfLines={fit ? 1 : numberOfLines}
      adjustsFontSizeToFit={fit}
      minimumFontScale={fit ? 0.4 : undefined}
      accessibilityRole={header ? 'header' : accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      accessibilityLiveRegion={accessibilityLiveRegion}
      style={[base, own.fontSize ? { lineHeight: undefined } : null, { color: color ?? (muted ? t.textMuted : t.text) }, face ? { fontFamily: face } : null, own]}>
      {children}
    </Text>
  );
}

/**
 * Text that starts with one of the app's own emoji (a category or group icon): "🍽️ Food & Dining", or
 * the emoji alone. The emoji is drawn as an icon in the look's style. Never use it for text people
 * typed themselves: their emoji stay as they are.
 */
export function Labelled({ text, variant = 'body', muted, color, style, numberOfLines }: { text: string; variant?: Variant; muted?: boolean; color?: string; style?: TextStyle; numberOfLines?: number }) {
  const t = useTheme();
  const g = splitLeadingIcon(text);
  if (!g)
    return (
      <T variant={variant} muted={muted} color={color} style={style} numberOfLines={numberOfLines}>
        {text}
      </T>
    );
  const size = (t.type[variant].fontSize as number) * 1.2;
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 7 }, style as ViewStyle]}>
      <Icon name={g.icon} size={size} color={color ?? (muted ? t.textMuted : t.text)} />
      {g.rest ? (
        <T variant={variant} muted={muted} color={color} numberOfLines={numberOfLines} style={{ flexShrink: 1 }}>
          {g.rest}
        </T>
      ) : null}
    </View>
  );
}

export function SectionHeader({ title, right }: { title: string; right?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: space.xl + 2, marginBottom: space.sm, gap: space.md }}>
      <T variant="h2" header color={t.title} style={{ flexShrink: 1 }}>
        {title}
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
  variant?: Variant;
  signed?: boolean;
  colored?: boolean;
}) {
  const t = useTheme();
  const color = !colored ? undefined : minor > 0 ? t.owed : minor < 0 ? t.owe : t.settled;
  const value = signed ? minor : Math.abs(minor);
  return (
    <T variant={variant} color={color} fit={variant === 'hero' || variant === 'h1'} style={font.money} accessibilityLabel={signed ? moneyPhrase(minor, currency) : undefined}>
      {formatMoney(value, currency, { showSign: signed })}
    </T>
  );
}

/** Someone's initial. In looks where people have a colour of their own, pass it from usePeopleColors. */
export function Avatar({ name, size = 36, color }: { name: string; size?: number; color?: string }) {
  const t = useTheme();
  const words = name.trim().split(/\s+/).filter(Boolean);
  const { people, initial } = t.form;
  const initials = words
    .map((w) => [...w][0])
    .slice(0, people ? 2 : 1)
    .join('')
    .toUpperCase();
  const [bg, fg] = people ? [color ?? '#5B5F6B', '#FFFFFF'] : initial === 'tile' ? [t.selBg, t.selText] : initial === 'ring' ? ['transparent', t.title] : [t.chipActive, t.look === 'bahi' ? t.selText : t.text];
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={{ width: size, height: size, borderRadius: initial === 'tile' ? t.radius.sm : size / 2, borderWidth: initial === 'ring' ? 1 : 0, borderColor: t.panelBorder, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}
    >
      <Text style={{ color: fg, fontFamily: people ? t.face.bold : t.look === 'silent' || t.look === 'minimal' ? t.face.regular : t.display, fontSize: size * (initials.length > 1 ? 0.36 : t.look === 'station' ? 0.62 : t.look === 'silent' || t.look === 'minimal' || t.look === 'office' ? 0.42 : 0.5) }}>{initials || '?'}</Text>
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
  const filled = variant === 'primary' || variant === 'danger';
  const bg = { primary: t.look === 'bahi' ? t.header : t.primary, secondary: t.form.button.soft ? t.chip : 'transparent', danger: t.danger, ghost: 'transparent' }[variant];
  const fg = { primary: t.look === 'bahi' ? t.headerText : t.primaryText, secondary: t.primary, danger: t.dangerText, ghost: t.primary }[variant];
  const small = Number(StyleSheet.flatten(style)?.paddingVertical ?? 99) <= 10;
  const text: TextStyle = small ? { fontFamily: t.face.semibold, fontSize: 15 } : { fontFamily: t.form.button.face, fontSize: t.form.button.size };
  const glyph = splitLeadingIcon(title);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled || loading}
      onPress={() => onPress()}
      style={({ pressed }) => [
        {
          backgroundColor: bg,
          borderRadius: t.radius.md,
          borderWidth: variant === 'secondary' ? t.form.button.line : 0,
          borderColor: t.look === 'faces' || t.look === 'office' ? t.inputBorder : t.primary,
          minHeight: small ? 36 : 50,
          paddingVertical: 10,
          paddingHorizontal: space.lg,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
        },
        style,
      ]}
    >
      {t.look === 'bahi' && filled && !small ? <Stitches rings={1} inset={4} radius={3} color={fg} /> : null}
      {t.look === 'classic' && filled && !small ? <View style={{ position: 'absolute', top: 3, left: 3, right: 3, bottom: 3, borderWidth: 0.8, borderColor: t.dark ? fg : '#D9BE7F', pointerEvents: 'none' }} /> : null}
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {glyph ? <Icon name={glyph.icon} size={(text.fontSize as number) * 1.15} color={fg} bold /> : null}
          <Text numberOfLines={small ? 1 : 2} style={[{ color: fg, textAlign: 'center' }, text]}>
            {glyph ? glyph.rest : title}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

export function Chip({
  label,
  active,
  onPress,
  style,
  accessibilityLabel,
}: {
  label: string;
  active?: boolean;
  onPress?: () => void;
  style?: ViewStyle;
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  const glyph = splitLeadingIcon(label);
  const { mark, line, filled } = t.form.chip;
  const under = mark === 'under';
  const fg = under ? (active ? t.text : t.textMuted) : active ? t.selText : t.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: !!active }}
      // Chips are ~36 pt tall: extend the touch target to the 44 pt minimum.
      hitSlop={{ top: 5, bottom: 5, left: 2, right: 2 }}
      onPress={
        onPress
          ? () => {
              hapticSelection();
              onPress();
            }
          : undefined
      }
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          minHeight: 38,
          paddingVertical: 6,
          paddingHorizontal: under ? 2 : 13,
          borderRadius: t.radius.pill,
          backgroundColor: under ? 'transparent' : active ? t.selBg : filled ? (t.look === 'office' ? t.card : t.chip) : 'transparent',
          ...(under
            ? { borderBottomWidth: 1.5, borderBottomColor: active ? t.text : 'transparent' }
            : { borderWidth: line, borderColor: active ? t.selBorder : t.look === 'faces' ? 'transparent' : t.look === 'station' || t.look === 'office' ? t.inputBorder : t.look === 'classic' ? t.panelBorder : t.border }),
          marginRight: under ? space.lg + 2 : space.sm,
          marginBottom: space.sm,
        },
        style,
      ]}
    >
      {glyph ? <Icon name={glyph.icon} size={18} color={fg} /> : null}
      <Text style={{ color: fg, fontFamily: active ? t.face.semibold : t.face.regular, fontSize: 15.5 }}>{glyph ? glyph.rest : label}</Text>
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
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: t.rule, backgroundColor: t.border }} />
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

/** The look's text input: a ruled line, a signboard outline, or a soft box. */
export function fieldStyle(t: Theme): TextStyle {
  return {
    color: t.text,
    fontFamily: t.face.regular,
    fontSize: 16.5,
    paddingVertical: 11,
    borderColor: t.inputBorder,
    ...(t.form.field.kind === 'under'
      ? { borderBottomWidth: t.form.field.line, paddingHorizontal: 2 }
      : { borderWidth: t.form.field.line, borderRadius: t.radius.md, paddingHorizontal: space.md, ...(t.form.field.fill ? { backgroundColor: t[t.form.field.fill] } : null) }),
  };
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
        // The visible label is a separate Text: give the input the same accessible name.
        accessibilityLabel={rest.accessibilityLabel ?? label}
        placeholderTextColor={t.textMuted}
        style={[fieldStyle(t), style]}
        {...rest}
      />
    </View>
  );
}

export function Empty({ emoji, title, body, action }: { emoji: string; title: string; body?: string; action?: ReactNode }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: space.xxl, gap: space.sm }}>
      <EmptyMark emoji={emoji} />
      <T variant="h3" header>
        {title}
      </T>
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

function EmptyMark({ emoji }: { emoji: string }) {
  const t = useTheme();
  const icon = iconFor(emoji);
  return icon ? <Icon name={icon} size={46} color={t.textMuted} /> : <Text style={{ fontSize: 40 }}>{emoji}</Text>;
}

/** On/off switch in the look's colours. */
export function Toggle({ value, onValueChange, accessibilityLabel, disabled }: { value: boolean; onValueChange: (v: boolean) => void; accessibilityLabel: string; disabled?: boolean }) {
  const t = useTheme();
  // react-native-web needs its own name for the "on" thumb colour.
  const web = { activeThumbColor: t.primaryText } as object;
  return (
    <Switch
      value={value}
      onValueChange={onValueChange}
      disabled={disabled}
      accessibilityLabel={accessibilityLabel}
      trackColor={{ false: t.dark ? '#55525C' : '#A9A6B0', true: t.primary }}
      thumbColor={value ? t.primaryText : '#FFFFFF'}
      {...(Platform.OS === 'web' ? web : null)}
    />
  );
}
