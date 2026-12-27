import { router, Tabs } from 'expo-router';
import { hapticTap } from '../../lib/haptics';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../../ui/Icon';
import { useTheme } from '../../ui/theme';
import { useNotificationRouting } from '../../features/notifications/routing';
import { totalUnread } from '../../db/repo/messages';
import { useDbQuery } from '../../hooks/useDbQuery';

const icon = (name: IconName) =>
  function TabIcon({ focused }: { focused: boolean }) {
    const t = useTheme();
    return <Icon name={name} size={24} color={focused ? t.tabActive : t.tabText} filled={focused && t.look !== 'station'} />;
  };

export default function TabsLayout() {
  // Here, not in the root layout: this only mounts once the navigator exists (DB open, app
  // unlocked), so a notification tapped on a cold start can navigate safely.
  useNotificationRouting();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const unread = useDbQuery((db) => totalUnread(db));
  const station = t.look === 'station';
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: t.tabActive,
        tabBarInactiveTintColor: t.tabText,
        tabBarActiveBackgroundColor: station ? '#FFD21C' : undefined,
        tabBarLabelStyle: { fontFamily: t.face.semibold, fontSize: 12 },
        tabBarStyle: {
          backgroundColor: t.tabBar,
          borderTopColor: station ? t.border : t.look === 'bahi' ? t.tabBar : t.border,
          borderTopWidth: station ? 3 : t.look === 'faces' ? 1 : 0,
          height: (station ? 67 : 62) + insets.bottom,
        },
        tabBarItemStyle: station ? { height: 64, paddingVertical: 5 } : { paddingVertical: 4 },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon('house') }} />
      <Tabs.Screen
        name="groups"
        options={{ title: 'Groups', tabBarIcon: icon('users-three'), tabBarBadge: unread ? (unread > 99 ? '99+' : unread) : undefined, tabBarBadgeStyle: { backgroundColor: t.selBg, color: t.selText } }}
      />
      <Tabs.Screen
        name="add"
        options={{
          title: 'Add',
          tabBarAccessibilityLabel: 'Add expense',
          // The centre slot opens the add-expense form: a brass seal, a black tile, or a plain button.
          tabBarButton: () => (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: station ? 'flex-start' : undefined }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add expense"
                onPress={() => {
                  hapticTap();
                  router.push('/expense/new');
                }}
                style={({ pressed }) => [
                  { alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.85 : 1 },
                  t.look === 'bahi'
                    ? { top: -20, width: 66, height: 66, borderRadius: 33, backgroundColor: '#FFD34D', borderWidth: 4, borderColor: t.tabBar }
                    : station
                      ? { width: '100%', height: 64, backgroundColor: '#131313' }
                      : { top: -12, width: 58, height: 58, borderRadius: 19, backgroundColor: t.primary },
                ]}
              >
                <Icon name="plus" size={28} bold color={t.look === 'bahi' ? '#7D0B12' : station ? '#FFD21C' : t.primaryText} />
              </Pressable>
            </View>
          ),
        }}
      />
      <Tabs.Screen name="insights" options={{ title: 'Insights', tabBarIcon: icon('chart-bar') }} />
      <Tabs.Screen name="bills" options={{ title: 'Bills', tabBarIcon: icon('tray') }} />
    </Tabs>
  );
}
