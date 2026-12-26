import { Pressable, Text, View, type ViewStyle } from 'react-native';
import { radius, space, useTheme } from './theme';

/** iOS-style segmented control used for in-screen tabs (group tabs, Bills, Insights). */
export function Segmented<K extends string>({
  options,
  value,
  onChange,
  style,
}: {
  options: { key: K; label: string; badge?: number }[];
  value: K;
  onChange: (k: K) => void;
  style?: ViewStyle;
}) {
  const t = useTheme();
  return (
    <View accessibilityRole="tablist" style={[{ flexDirection: 'row', backgroundColor: t.chip, borderRadius: radius.md, padding: 3 }, style]}>
      {options.map((o) => {
        const active = o.key === value;
        return (
          <Pressable
            key={o.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={o.badge ? `${o.label}, ${o.badge} new` : o.label}
            testID={`tab-${o.key}`}
            onPress={() => onChange(o.key)}
            hitSlop={{ top: 4, bottom: 4 }}
            style={{ flex: 1, minHeight: 40, justifyContent: 'center', paddingVertical: space.sm, borderRadius: radius.sm, backgroundColor: active ? t.card : 'transparent', alignItems: 'center' }}
          >
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: active ? t.primary : t.textMuted, fontWeight: active ? '700' : '500' }}>
              {o.label}
              {o.badge ? ` (${o.badge})` : ''}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
