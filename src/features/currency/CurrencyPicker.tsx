/**
 * Currency selection: a compact button that shows the active currency next to an amount, and a
 * searchable full-screen list. Accessible by name ("Currency: US dollar, USD. Change currency").
 */
import { useState } from 'react';
import { FlatList, Modal, Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { currencyInfo, searchCurrencies } from '../../domain/currencies';
import { Field, Labelled, T } from '../../ui/components';
import { space, useTheme } from '../../ui/theme';
import { useReducedMotion } from '../../lib/motion';

export function CurrencyButton({ code, onPress, size = 'large' }: { code: string; onPress: () => void; size?: 'large' | 'small' }) {
  const t = useTheme();
  const info = currencyInfo(code);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Currency: ${info.name}, ${code}. Change currency`}
      hitSlop={8}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: space.sm,
        paddingVertical: 4,
        borderRadius: t.radius.md,
        backgroundColor: pressed ? t.chipActive : t.chip,
        marginRight: space.sm,
      })}
    >
      <T variant={size === 'large' ? 'h2' : 'h3'} muted>
        {info.symbol}
      </T>
      {info.symbol !== code ? (
        <T variant="small" muted style={{ marginLeft: 4 }}>
          {code}
        </T>
      ) : null}
      <Labelled variant="small" muted style={{ marginLeft: 2 }} text="▾" />
    </Pressable>
  );
}

export function CurrencyPicker({
  visible,
  value,
  base,
  onSelect,
  onClose,
}: {
  visible: boolean;
  value: string;
  base: string;
  onSelect: (code: string) => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const [q, setQ] = useState('');
  const reducedMotion = useReducedMotion();
  const list = searchCurrencies(q, base);
  const close = () => {
    setQ('');
    onClose();
  };
  return (
    <Modal visible={visible} animationType={reducedMotion ? 'none' : 'slide'} presentationStyle="pageSheet" onRequestClose={close} transparent={false}>
      <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top', 'bottom']}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: space.lg }}>
          <T variant="h2">Currency</T>
          <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Close currency list" hitSlop={10}>
            <T variant="h3" color={t.primary}>
              Done
            </T>
          </Pressable>
        </View>
        <View style={{ paddingHorizontal: space.lg }}>
          <Field placeholder="Search: dollar, EUR, yen…" value={q} onChangeText={setQ} accessibilityLabel="Search currencies" autoCorrect={false} />
        </View>
        <FlatList
          data={list}
          keyExtractor={(c) => c.code}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xl }}
          ListEmptyComponent={<T muted>No currency matches “{q}”.</T>}
          renderItem={({ item }) => {
            const active = item.code === value;
            return (
              <Pressable
                onPress={() => {
                  onSelect(item.code);
                  close();
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`${item.name}, ${item.code}${item.code === base ? ', your base currency' : ''}`}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingVertical: space.md,
                  borderBottomWidth: 1,
                  borderBottomColor: t.border,
                  backgroundColor: pressed ? t.chip : 'transparent',
                })}
              >
                <T variant="h3" style={{ width: 56 }}>
                  {item.symbol}
                </T>
                <View style={{ flex: 1 }}>
                  <T>{item.name}</T>
                  <T variant="small" muted>
                    {item.code}
                    {item.code === base ? ' · base currency' : item.ecb ? '' : ' · rate entered by you'}
                  </T>
                </View>
                {active ? <Labelled color={t.primary} text="✓" /> : null}
              </Pressable>
            );
          }}
        />
      </SafeAreaView>
    </Modal>
  );
}
