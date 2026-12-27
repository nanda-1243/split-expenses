import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { ICONS, type IconName } from './icons.generated';
import { useTheme } from './theme';

export type { IconName };

/** A line icon in the weight that suits the look. Decorative: the control around it carries the label. */
export function Icon({ name, size = 22, color, filled, bold }: { name: IconName; size?: number; color?: string; filled?: boolean; bold?: boolean }) {
  const t = useTheme();
  const d = ICONS[name][filled ? 2 : bold || t.look === 'station' ? 1 : 0];
  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={size} viewBox="0 0 256 256">
        <Path d={d} fill={color ?? t.text} />
      </Svg>
    </View>
  );
}
