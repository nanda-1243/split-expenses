/** The backgrounds side by side: the person's own photo first, where it stays, then the scenes with the group's own name on them, and the photos that come with the app as they are. Swipe for more, tap to pick. */
import { useMemo, type ReactNode } from 'react';
import { FlatList, Image, Pressable, View } from 'react-native';
import { hapticSelection } from '../../../lib/haptics';
import { Labelled, T } from '../../../ui/components';
import { space, useTheme } from '../../../ui/theme';
import { photoSource } from './bundledPhotos';
import { costPicture } from './costPicture';
import { PictureSvg } from './PictureSvg';
import { SCENES } from './scenes';
import { PHOTO_ID } from './scenes/photo';

const WIDTH = 92;
/** Room around a picture for the outline of the picked one. */
const RING = 5;
const STEP = WIDTH + 2 * RING + space.sm;

interface Props {
  groupName: string;
  totalMinor: number;
  currency: string;
  /** The id of the picked background. */
  picked: string;
  onPick: (id: string) => void;
  /** The address of the person's photo; null offers to add one; undefined where they can't have one. */
  photo: string | null | undefined;
  onAddPhoto: () => void;
}

export function ScenePicker({ groupName, totalMinor, currency, picked, onPick, photo, onAddPhoto }: Props) {
  const t = useTheme();
  // Corners of the look, but never rounder than suits a picture this small. The outline goes around them.
  const corner = Math.min(9, t.radius.lg);
  const ring = corner && corner + RING;
  // The picture with an empty table: the whole scene, cheap to draw.
  const small = useMemo(() => new Map(SCENES.filter((s) => !s.photo).map((s) => [s.id, costPicture({ groupName, rows: [], totalMinor, currency }, s)])), [groupName, totalMinor, currency]);
  // Some scenes make a shorter picture. They stand on the same line as the rest, so the names line up.
  const height = Math.max(...[...small.values()].map((p) => (WIDTH * p.height) / p.width));

  const plain = (address: string) => <Image source={photoSource(address)} style={{ width: WIDTH, height }} resizeMode="cover" />;

  const choice = (id: string, name: string, picture: ReactNode, onPress: () => void, hint?: string) => {
    const on = id === picked;
    return (
      <Pressable
        accessibilityRole="radio"
        accessibilityState={{ checked: on }}
        accessibilityLabel={name}
        accessibilityHint={hint}
        onPress={() => {
          hapticSelection();
          onPress();
        }}
        style={{ width: WIDTH + 2 * RING, marginRight: space.sm }}
      >
        <View style={{ height: height + 2 * RING, justifyContent: 'flex-end' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View style={{ padding: 2, borderWidth: RING - 2, borderColor: on ? t.primary : 'transparent', borderRadius: ring }}>
            <View style={{ borderRadius: corner, overflow: 'hidden', pointerEvents: 'none' }}>{picture}</View>
          </View>
        </View>
        <T variant="caption" muted={!on} numberOfLines={2} style={{ textAlign: 'center', marginTop: space.xs }}>
          {name}
        </T>
      </Pressable>
    );
  };

  return (
    <View style={{ flexDirection: 'row' }} accessibilityRole="radiogroup" accessibilityLabel="Background">
      {photo === undefined
        ? null
        : choice(
            PHOTO_ID,
            'Your photo',
            photo ? (
              plain(photo)
            ) : (
              <View style={{ width: WIDTH, height, borderRadius: corner, borderWidth: 1.5, borderStyle: 'dashed', borderColor: t.textMuted, backgroundColor: t.chip, alignItems: 'center', justifyContent: 'center' }}>
                <Labelled text="📷" variant="h2" muted />
              </View>
            ),
            photo ? () => onPick(PHOTO_ID) : onAddPhoto,
            photo ? undefined : 'Take or choose one',
          )}
      <FlatList
        horizontal
        style={{ flex: 1 }}
        data={SCENES}
        keyExtractor={(s) => s.id}
        extraData={picked}
        initialNumToRender={5}
        initialScrollIndex={Math.max(0, SCENES.findIndex((s) => s.id === picked) - 1)}
        getItemLayout={(_, index) => ({ length: STEP, offset: STEP * index, index })}
        showsHorizontalScrollIndicator={false}
        renderItem={({ item }) => choice(item.id, item.name, item.photo ? plain(item.photo) : <PictureSvg picture={small.get(item.id)!} width={WIDTH} />, () => onPick(item.id))}
      />
    </View>
  );
}
