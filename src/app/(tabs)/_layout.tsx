import { router, Tabs } from 'expo-router';
import { hapticTap } from '../../lib/haptics';
import { Pressable, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../../ui/Icon';
import { useTheme, type Look, type Theme } from '../../ui/theme';
import { useNotificationRouting } from '../../features/notifications/routing';
import { totalUnread } from '../../db/repo/messages';
import { useDbQuery } from '../../hooks/useDbQuery';

const icon = (name: IconName) =>
  function TabIcon({ focused }: { focused: boolean }) {
    const t = useTheme();
    return <Icon name={name} size={24} color={focused ? t.tabActive : t.tabText} filled={focused && !t.form.boldIcons && t.look !== 'minimal'} />;
  };

/** The centre slot opens the add-expense form: a brass seal, a black tile, or something plainer. */
const ADD: Record<Look, (t: Theme) => { box: ViewStyle; icon: string; size?: number }> = {
  bahi: (t) => ({ box: { top: -20, width: 66, height: 66, borderRadius: 33, backgroundColor: '#FFD34D', borderWidth: 4, borderColor: t.tabBar }, icon: '#7D0B12' }),
  station: () => ({ box: { width: '100%', height: 64, backgroundColor: '#131313' }, icon: '#FFD21C' }),
  faces: (t) => ({ box: { top: -12, width: 58, height: 58, borderRadius: 19, backgroundColor: t.primary }, icon: t.primaryText }),
  silent: (t) => ({ box: { top: -4, width: 54, height: 54, borderRadius: 27, backgroundColor: t.primary }, icon: t.primaryText, size: 24 }),
  minimal: (t) => ({ box: { width: 52, height: 52, borderRadius: 26, borderWidth: 1, borderColor: t.text }, icon: t.text, size: 24 }),
  office: (t) => ({ box: { width: 56, height: 44, borderRadius: 9, backgroundColor: t.primary }, icon: t.primaryText, size: 24 }),
  classic: (t) => ({ box: { top: -10, width: 58, height: 58, borderRadius: 29, backgroundColor: t.primary, borderWidth: 2, borderColor: t.panelBorder }, icon: t.primaryText, size: 25 }),
};

export default function TabsLayout() {
  // Here, not in the root layout: this only mounts once the navigator exists (DB open, app
  // unlocked), so a notification tapped on a cold start can navigate safely.
  useNotificationRouting();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const unread = useDbQuery((db) => totalUnread(db));
  const station = t.look === 'station';
  const add = ADD[t.look](t);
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
          borderTopColor: t.look === 'bahi' ? t.tabBar : t.look === 'classic' ? t.panelBorder : t.border,
          borderTopWidth: station ? 3 : t.look === 'bahi' || t.look === 'silent' ? 0 : 1,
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
          tabBarButton: () => (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: station ? 'flex-start' : t.look === 'minimal' || t.look === 'office' ? 'center' : undefined }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add expense"
                onPress={() => {
                  hapticTap();
                  router.push('/expense/new');
                }}
                style={({ pressed }) => [{ alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.85 : 1 }, add.box]}
              >
                <Icon name="plus" size={add.size ?? 28} bold={!add.size || t.look === 'office'} color={add.icon} />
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
