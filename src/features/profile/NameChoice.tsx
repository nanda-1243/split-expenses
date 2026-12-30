/** "Which name should friends see?": your own name, or the one an import or an invite brought. */
import { Pressable, View } from 'react-native';
import { T } from '../../ui/components';
import { space, useTheme } from '../../ui/theme';

export function NameChoice({ mine, offered, from, value, onChange }: { mine: string; offered: string; from: string; value: string | null; onChange: (name: string) => void }) {
  const t = useTheme();
  const option = (name: string, hint: string) => {
    const on = value === name;
    return (
      <Pressable
        key={hint}
        onPress={() => onChange(name)}
        accessibilityRole="radio"
        accessibilityState={{ checked: on }}
        accessibilityLabel={`${name}, ${hint}`}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: t.radius.md, borderWidth: on ? 2 : 1, borderColor: on ? t.primary : t.inputBorder, opacity: pressed ? 0.7 : 1 })}
      >
        <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: on ? t.primary : t.inputBorder, alignItems: 'center', justifyContent: 'center' }}>
          {on ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: t.primary }} /> : null}
        </View>
        <View style={{ flex: 1 }}>
          <T variant="h3">{name}</T>
          <T variant="small" muted>
            {hint}
          </T>
        </View>
      </Pressable>
    );
  };
  return (
    <View accessibilityRole="radiogroup" style={{ marginTop: space.lg, gap: space.sm }}>
      <T variant="h3" header>
        Which name should friends see?
      </T>
      {option(mine, 'Your name now')}
      {option(offered, from)}
    </View>
  );
}
