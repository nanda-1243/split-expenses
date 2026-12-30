/** The scenes side by side, each with the group's own name on it. Swipe for more, tap to pick. */
import { useMemo } from 'react';
import { FlatList, Pressable, View } from 'react-native';
import { hapticSelection } from '../../../lib/haptics';
import { T } from '../../../ui/components';
import { space, useTheme } from '../../../ui/theme';
import { costPicture } from './costPicture';
import { PictureSvg } from './PictureSvg';
import { SCENES } from './scenes';
import type { Scene } from './scenes/scene';

const WIDTH = 92;
/** Room around a scene for the outline of the picked one. */
const RING = 5;

export function ScenePicker({ groupName, totalMinor, currency, picked, onPick }: { groupName: string; totalMinor: number; currency: string; picked: Scene; onPick: (scene: Scene) => void }) {
  const t = useTheme();
  // The picture with an empty table: the whole scene, cheap to draw.
  const small = useMemo(() => new Map(SCENES.map((s) => [s.id, costPicture({ groupName, rows: [], totalMinor, currency }, s)])), [groupName, totalMinor, currency]);
  return (
    <FlatList
      horizontal
      data={SCENES}
      keyExtractor={(s) => s.id}
      extraData={picked}
      initialNumToRender={5}
      initialScrollIndex={Math.max(0, SCENES.indexOf(picked) - 1)}
      getItemLayout={(_, index) => ({ length: WIDTH + 2 * RING + space.sm, offset: (WIDTH + 2 * RING + space.sm) * index, index })}
      showsHorizontalScrollIndicator={false}
      accessibilityRole="radiogroup"
      accessibilityLabel="Background"
      renderItem={({ item }) => {
        const on = item.id === picked.id;
        return (
          <Pressable
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={item.name}
            onPress={() => {
              hapticSelection();
              onPick(item);
            }}
            style={{ width: WIDTH + 2 * RING, marginRight: space.sm }}
          >
            <View style={{ padding: 2, borderWidth: RING - 2, borderColor: on ? t.primary : 'transparent', borderRadius: 14 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <View style={{ borderRadius: 9, overflow: 'hidden', pointerEvents: 'none' }}>
                <PictureSvg picture={small.get(item.id)!} width={WIDTH} />
              </View>
            </View>
            <T variant="caption" muted={!on} numberOfLines={2} style={{ textAlign: 'center', marginTop: space.xs }}>
              {item.name}
            </T>
          </Pressable>
        );
      }}
    />
  );
}
