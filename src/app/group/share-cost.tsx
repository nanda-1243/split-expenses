/** "Share with the group" under Cost per member: pick a background or your own photo, see the picture, send it. Or send the words. */
import { useLocalSearchParams } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Platform, Share, View } from 'react-native';
import type Svg from 'react-native-svg';
import { getDb } from '../../db/client';
import { groupSummary } from '../../db/queries/groupReports';
import { getGroup } from '../../db/repo/groups';
import { getSceneChoice, setSceneChoice } from '../../db/repo/sceneChoice';
import { costPicture, MAX_PICTURE_ROWS } from '../../features/group/picture/costPicture';
import { CreditLine } from '../../features/group/picture/CreditLine';
import { ownPhoto } from '../../features/group/picture/ownPhoto';
import { PhotoButtons } from '../../features/group/picture/PhotoButtons';
import { PictureSvg, toPng } from '../../features/group/picture/PictureSvg';
import { ScenePicker } from '../../features/group/picture/ScenePicker';
import { sceneFor } from '../../features/group/picture/scenes';
import { PHOTO_ID, photoScene } from '../../features/group/picture/scenes/photo';
import { photoCredit } from '../../features/group/picture/scenes/photos';
import { spendingRows, spendingShareText } from '../../features/group/spendingShare';
import { useDbQuery } from '../../hooks/useDbQuery';
import { goBack } from '../../lib/nav';
import { savePng, sharePng } from '../../lib/sharePicture';
import { Button, Empty, Screen, T } from '../../ui/components';
import { space, useTheme } from '../../ui/theme';

export default function ShareCost() {
  const t = useTheme();
  const { id, currency: asked } = useLocalSearchParams<{ id: string; currency?: string }>();
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const [failed, setFailed] = useState(false);
  const [photo, setPhoto] = useState(() => ownPhoto(getDb().db));
  const [addingPhoto, setAddingPhoto] = useState(false);
  /** The photo that can be drawn by now, and one that this phone can't open. */
  const [loaded, setLoaded] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  const svg = useRef<Svg>(null);

  const data = useDbQuery(
    (db, me) => {
      const group = id ? getGroup(db, id) : undefined;
      const s = group && !group.deletedAt ? groupSummary(db, id, asked) : null;
      if (!group || !s || !s.members.length) return null;
      const rows = spendingRows(s.members, me);
      // A 1:1 is named after the other person on this phone. They would read their own name.
      const groupName = group.type === 'direct' ? rows.map((r) => r.name).join(' & ') : group.name;
      return { groupName, type: group.type, rows, totalMinor: s.totalSpendMinor, currency: s.currency, remembered: getSceneChoice(db, group.type) };
    },
    [id, asked],
  );
  const choice = picked ?? data?.remembered ?? null;
  const type = data?.type;
  const scene = useMemo(() => (type ? (choice === PHOTO_ID && photo ? photoScene(photo) : sceneFor(choice, type)) : null), [choice, photo, type]);
  const picture = useMemo(() => (data && scene && data.rows.length <= MAX_PICTURE_ROWS ? costPicture(data, scene) : null), [data, scene]);

  if (!data || !scene)
    return (
      <Screen edges={['bottom']}>
        <Empty emoji="🤷" title="Group not found" body="It may have been deleted." action={<Button title="Go back" variant="secondary" onPress={() => goBack('/groups')} />} />
      </Screen>
    );

  // Browsers can't share a file from here.
  const canSend = !!picture && Platform.OS !== 'web';
  const withPhoto = scene.id === PHOTO_ID;
  const credit = photoCredit(scene.id);
  const pick = (sceneId: string) => {
    setAddingPhoto(false);
    setBroken(false);
    setPicked(sceneId);
    setSceneChoice(getDb().db, data.type, sceneId);
  };
  const sendText = () => void Share.share({ message: spendingShareText(data.groupName, data.rows, data.totalMinor, data.currency) });
  const sendPicture = async () => {
    setMaking(true);
    setFailed(false);
    try {
      const uri = await savePng('hisaab-cost-per-member.png', await toPng(svg.current!, picture!));
      setMaking(false);
      await sharePng(uri, `${data.groupName}: cost per member`);
    } catch {
      setMaking(false);
      setFailed(true);
      sendText();
    }
  };

  return (
    <Screen
      edges={[]}
      footer={
        <View style={{ gap: space.sm }}>
          {failed ? (
            <T muted accessibilityLiveRegion="polite" style={{ textAlign: 'center' }}>
              The picture didn’t work on this phone, so here is the text.
            </T>
          ) : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button title="Send as text" variant={canSend ? 'secondary' : 'primary'} onPress={sendText} style={{ flexGrow: 1 }} />
            {canSend ? <Button title="Send picture" loading={making || (!!scene.photo && loaded !== scene.photo)} onPress={() => void sendPicture()} style={{ flexGrow: 2 }} /> : null}
          </View>
        </View>
      }
    >
      {picture ? (
        <>
          <ScenePicker
            groupName={data.groupName}
            totalMinor={data.totalMinor}
            currency={data.currency}
            picked={scene.id}
            onPick={pick}
            photo={Platform.OS === 'web' ? undefined : photo}
            onAddPhoto={() => setAddingPhoto(true)}
          />
          {broken ? <T style={{ marginTop: space.md }}>Your photo can’t be opened on this phone. Take or choose it again.</T> : null}
          {withPhoto || addingPhoto ? (
            <PhotoButtons
              has={withPhoto}
              onPhoto={(uri) => {
                setPhoto(uri);
                if (uri) pick(PHOTO_ID);
              }}
            />
          ) : null}
          {credit ? <CreditLine credit={credit} /> : null}
          <View
            style={{ marginTop: space.lg, borderRadius: t.radius.lg, overflow: 'hidden' }}
            onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
            accessible
            accessibilityRole="image"
            accessibilityLabel={`The picture you’ll send: cost per member of ${data.groupName}, on ${withPhoto ? 'your photo' : scene.name}. Send as text has the same in words.`}
          >
            {width > 0 ? (
              <PictureSvg
                picture={picture}
                width={width}
                svgRef={svg}
                onPhoto={(ok) => {
                  // One that comes with the app holds nothing up: without it the words stand on the dark ground.
                  if (ok || !withPhoto) return setLoaded(scene.photo!);
                  setPhoto(null);
                  setBroken(true);
                  setAddingPhoto(true);
                }}
              />
            ) : null}
          </View>
        </>
      ) : (
        <T>{`This group has more than ${MAX_PICTURE_ROWS} members, too many to read on one picture. The text has them all.`}</T>
      )}
    </Screen>
  );
}
