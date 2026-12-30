/** "Which name should friends see?": your own name, or the one an import or an invite brought. */
import { View } from 'react-native';
import { T } from '../../ui/components';
import { RadioRow } from '../../ui/RadioRow';
import { space } from '../../ui/theme';

export function NameChoice({ mine, offered, from, value, onChange }: { mine: string; offered: string; from: string; value: string | null; onChange: (name: string) => void }) {
  return (
    <View accessibilityRole="radiogroup" style={{ marginTop: space.lg, gap: space.sm }}>
      <T variant="h3" header>
        Which name should friends see?
      </T>
      <RadioRow label={mine} hint="Your name now" checked={value === mine} onPress={() => onChange(mine)} />
      <RadioRow label={offered} hint={from} checked={value === offered} onPress={() => onChange(offered)} />
    </View>
  );
}
