import { router, Tabs } from 'expo-router';
import { hapticTap } from '../../lib/haptics';
import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../../ui/theme';
import { useNotificationRouting } from '../../features/notifications/routing';
import { totalUnread } from '../../db/repo/messages';
import { useDbQuery } from '../../hooks/useDbQuery';

const icon = (glyph: string) =>
  function TabIcon({ focused }: { focused: boolean }) {
    return <Text style={{ fontSize: 20, opacity: focused ? 1 : 0.5 }}>{glyph}</Text>;
  };

export default function TabsLayout() {
  // Here, not in the root layout: this only mounts once the navigator exists (DB open, app
  // unlocked), so a notification tapped on a cold start can navigate safely.
  useNotificationRouting();
  const t = useTheme();
  const unread = useDbQuery((db) => totalUnread(db));
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: t.primary,
        tabBarInactiveTintColor: t.textMuted,
        tabBarStyle: { backgroundColor: t.card, borderTopColor: t.border },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon('🏠') }} />
      <Tabs.Screen
        name="groups"
        options={{ title: 'Groups', tabBarIcon: icon('👥'), tabBarBadge: unread ? (unread > 99 ? '99+' : unread) : undefined, tabBarBadgeStyle: { backgroundColor: t.primary, color: t.primaryText } }}
      />
      <Tabs.Screen
        name="add"
        options={{
          title: 'Add',
          tabBarAccessibilityLabel: 'Add expense',
          // The center slot is a raised FAB that opens the add-expense modal.
          tabBarButton: () => (
            <View style={{ flex: 1, alignItems: 'center' }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add expense"
                onPress={() => {
                  hapticTap();
                  router.push('/expense/new');
                }}
                style={({ pressed }) => ({
                  top: -18,
                  width: 60,
                  height: 60,
                  borderRadius: 30,
                  backgroundColor: t.primary,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: pressed ? 0.85 : 1,
                  elevation: 6,
                  shadowColor: '#000',
                  shadowOpacity: 0.2,
                  shadowRadius: 8,
                  shadowOffset: { width: 0, height: 4 },
                })}
              >
                <Text style={{ color: t.primaryText, fontSize: 32, lineHeight: 34, fontWeight: '300' }}>＋</Text>
              </Pressable>
            </View>
          ),
        }}
      />
      <Tabs.Screen name="insights" options={{ title: 'Insights', tabBarIcon: icon('📊') }} />
      <Tabs.Screen name="bills" options={{ title: 'Bills', tabBarIcon: icon('🧾') }} />
    </Tabs>
  );
}
