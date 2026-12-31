/** Printed lines of the Classic look: a double rule, a small ornament and the dots that lead to an amount. Decorative. */
import { View, type ViewStyle } from 'react-native';
import Svg, { Line, Path } from 'react-native-svg';
import { useTheme } from './theme';

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const };

export function DoubleRule({ style, flip }: { style?: ViewStyle; flip?: boolean }) {
  const t = useTheme();
  const [thick, thin] = [<View key="a" style={{ height: 2, backgroundColor: t.title }} />, <View key="b" style={{ height: 1, backgroundColor: t.panelBorder }} />];
  return (
    <View style={[{ gap: 2 }, style]} {...hidden}>
      {flip ? [thin, thick] : [thick, thin]}
    </View>
  );
}

/** A gold line with a small diamond in the middle. */
export function Ornament({ width = 120, style }: { width?: number; style?: ViewStyle }) {
  const t = useTheme();
  const line = <View style={{ flex: 1, height: 1, backgroundColor: t.panelBorder }} />;
  return (
    <View style={[{ width, flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'center' }, style]} {...hidden}>
      {line}
      <Svg width={9} height={9} viewBox="0 0 10 10">
        <Path d="M5 0L10 5L5 10L0 5Z" fill={t.panelBorder} />
      </Svg>
      {line}
    </View>
  );
}

/** Fills the room between a name and its amount, as in a printed list. */
export function Leader({ lift = 7 }: { lift?: number }) {
  const t = useTheme();
  return (
    <View style={{ flex: 1, minWidth: 14, height: 2, marginBottom: lift, marginHorizontal: 5, overflow: 'hidden' }} {...hidden}>
      <Svg width={360} height={2}>
        <Line x1={1} y1={1} x2={360} y2={1} stroke={t.textMuted} strokeOpacity={0.75} strokeWidth={1.4} strokeDasharray="0.1 5" strokeLinecap="round" />
      </Svg>
    </View>
  );
}
