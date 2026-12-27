import { Pressable, Text, View, type ViewStyle } from 'react-native';
import { space, useTheme } from './theme';

/**
 * In-screen tabs (group tabs, Bills, Insights): ledger index tabs, a signboard strip, or a plain
 * underlined row, depending on the look. `onHeader` sits on the coloured page header.
 */
export function Segmented<K extends string>({
  options,
  value,
  onChange,
  style,
  onHeader,
}: {
  options: { key: K; label: string; badge?: number }[];
  value: K;
  onChange: (k: K) => void;
  style?: ViewStyle;
  onHeader?: boolean;
}) {
  const t = useTheme();
  const bahi = t.look === 'bahi';
  const station = t.look === 'station';
  const line = station ? (onHeader ? '#131313' : t.inputBorder) : t.border;
  return (
    <View
      accessibilityRole="tablist"
      style={[
        { flexDirection: 'row' },
        bahi ? { gap: 4, borderBottomWidth: onHeader ? 0 : 1.5, borderBottomColor: t.primary } : null,
        station ? { borderTopWidth: onHeader ? 3 : 2, borderBottomWidth: onHeader ? 3 : 2, borderLeftWidth: onHeader ? 0 : 2, borderRightWidth: onHeader ? 0 : 2, borderColor: line, borderRadius: onHeader ? 0 : t.radius.sm, overflow: 'hidden' } : null,
        t.look === 'faces' ? { borderBottomWidth: 1, borderBottomColor: t.border } : null,
        style,
      ]}
    >
      {options.map((o) => {
        const active = o.key === value;
        const [bg, fg] = bahi
          ? onHeader
            ? active ? [t.bg, t.primary] : [t.dark ? '#5C080D' : '#8F0C14', t.headerMuted]
            : active ? [t.selBg, t.selText] : [t.chip, t.textMuted]
          : station
            ? active ? (onHeader ? ['#131313', '#FFD21C'] : [t.selBg, t.selText]) : ['transparent', onHeader ? t.headerText : t.text]
            : ['transparent', active ? t.text : t.textMuted];
        return (
          <Pressable
            key={o.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={o.badge ? `${o.label}, ${o.badge} new` : o.label}
            testID={`tab-${o.key}`}
            onPress={() => onChange(o.key)}
            hitSlop={{ top: 4, bottom: 4 }}
            style={{
              // As wide as its word plus an equal part of the rest: five tabs fit a small phone uncut.
              flexGrow: 1,
              flexShrink: 1,
              flexBasis: 'auto',
              minHeight: 42,
              justifyContent: 'center',
              alignItems: 'center',
              paddingVertical: space.sm,
              paddingHorizontal: 4,
              backgroundColor: bg,
              borderTopLeftRadius: bahi ? 7 : 0,
              borderTopRightRadius: bahi ? 7 : 0,
              borderBottomWidth: t.look === 'faces' ? 3 : 0,
              borderBottomColor: active ? t.primary : 'transparent',
            }}
          >
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ color: fg, fontFamily: active ? t.face.bold : t.face.regular, fontSize: 15.5 }}>
              {o.label}
              {o.badge ? ` (${o.badge})` : ''}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
