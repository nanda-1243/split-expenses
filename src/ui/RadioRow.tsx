/** One option of a radio group: a name, and what picking it means. Put them in a View with role radiogroup. */
import { Pressable, View } from 'react-native';
import { T } from './components';
import { space, useTheme } from './theme';

export function RadioRow({ label, hint, checked, onPress, disabled }: { label: string; hint?: string; checked: boolean; onPress: () => void; disabled?: boolean }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityState={{ checked, disabled: !!disabled }}
      accessibilityLabel={hint ? `${label}, ${hint}` : label}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: t.radius.md, borderWidth: checked ? 2 : 1, borderColor: checked ? t.primary : t.inputBorder, borderStyle: disabled ? 'dashed' : 'solid', opacity: pressed ? 0.7 : 1 })}
    >
      {disabled ? null : (
        <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: checked ? t.primary : t.inputBorder, alignItems: 'center', justifyContent: 'center' }}>
          {checked ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: t.primary }} /> : null}
        </View>
      )}
      <View style={{ flex: 1 }}>
        <T variant="h3" muted={disabled}>
          {label}
        </T>
        {hint ? (
          <T variant="small" muted>
            {hint}
          </T>
        ) : null}
      </View>
    </Pressable>
  );
}
