/** "Share with the group" under Cost per member: sends the table as a picture, or as text. */
import { useEffect, useRef, useState } from 'react';
import { PixelRatio, Platform, Pressable, Share, View } from 'react-native';
import type Svg from 'react-native-svg';
import type { GroupType } from '../../db/schema';
import { savePng, sharePng } from '../../lib/sharePicture';
import { T } from '../../ui/components';
import { space, useTheme } from '../../ui/theme';
import { costPicture, MAX_PICTURE_ROWS, type CostPicture } from './picture/costPicture';
import { PictureSvg } from './picture/PictureSvg';
import { sceneFor } from './picture/scenes';
import { spendingShareText, type MemberSpendingRow } from './spendingShare';

/** A phone that hasn't drawn the picture by then won't: the text goes instead. */
const GIVE_UP_MS = 8000;

export function ShareCost({ name, type, rows, totalMinor, currency }: { name: string; type: GroupType; rows: MemberSpendingRow[]; totalMinor: number; currency: string }) {
  const t = useTheme();
  const [picture, setPicture] = useState<CostPicture | null>(null);

  const shareText = () => void Share.share({ message: spendingShareText(name, rows, totalMinor, currency) });
  const sharePicture = () => {
    // Browsers can't share a file from here.
    if (Platform.OS === 'web' || rows.length > MAX_PICTURE_ROWS) return shareText();
    try {
      setPicture(costPicture({ groupName: name, rows, totalMinor, currency }, sceneFor(null, type)));
    } catch {
      shareText();
    }
  };
  const onDrawn = async (png: string | null) => {
    try {
      if (!png) throw new Error('not drawn');
      const uri = await savePng('hisaab-cost-per-member.png', png);
      setPicture(null);
      await sharePng(uri, `${name}: cost per member`);
    } catch {
      setPicture(null);
      shareText();
    }
  };

  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.xl, marginTop: space.sm }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Share cost per member as a picture"
        accessibilityState={{ busy: !!picture, disabled: !!picture }}
        disabled={!!picture}
        onPress={sharePicture}
        style={{ minHeight: 44, justifyContent: 'center' }}
      >
        <T variant="h3" color={t.primary}>
          {picture ? 'Making the picture…' : 'Share with the group'}
        </T>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Share cost per member as text" onPress={shareText} style={{ minHeight: 44, justifyContent: 'center' }}>
        <T color={t.primary}>Send as text</T>
      </Pressable>
      {picture ? <Darkroom picture={picture} onDrawn={onDrawn} /> : null}
    </View>
  );
}

/**
 * Draws the picture on the screen, too small and faint to see, and hands it over as a PNG: the phone
 * only makes a file of a drawing that is on the screen. Calls back once, with null when it didn't work.
 */
function Darkroom({ picture, onDrawn }: { picture: CostPicture; onDrawn: (png: string | null) => void }) {
  const svg = useRef<Svg>(null);
  const done = useRef(onDrawn);
  useEffect(() => {
    let open = true;
    const finish = (png: string | null) => {
      if (!open) return;
      open = false;
      clearTimeout(timer);
      done.current(png);
    };
    const timer = setTimeout(() => finish(null), GIVE_UP_MS);
    // iOS counts in points, Android in pixels.
    const unit = Platform.OS === 'ios' ? PixelRatio.get() : 1;
    try {
      svg.current?.toDataURL((png) => finish(png), { width: Math.round(picture.pixels.width / unit), height: Math.round(picture.pixels.height / unit) });
    } catch {
      finish(null);
    }
    return () => {
      open = false;
      clearTimeout(timer);
    };
  }, [picture]);
  return (
    <View style={{ position: 'absolute', left: 0, top: 0, opacity: 0.01, pointerEvents: 'none' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <PictureSvg picture={picture} height={40} svgRef={svg} />
    </View>
  );
}
