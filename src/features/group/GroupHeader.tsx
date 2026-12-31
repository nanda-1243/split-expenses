/** The group page's own header, in the look's form: cloth cover, station sign, an illustrated cover, or a quiet one. */
import { StatusBar } from 'expo-status-bar';
import { View } from 'react-native';
import type { GroupType } from '../../db/schema';
import { goBack } from '../../lib/nav';
import { IconButton, T } from '../../ui/components';
import { Stitches } from '../../ui/Cloth';
import { GroupCover } from '../../ui/GroupCover';
import { Segmented } from '../../ui/Segmented';
import { space, useTheme } from '../../ui/theme';
import { Bolts } from '../home/Standing';
import { ClassicHeader, MinimalHeader, OfficeHeader, SilentHeader } from './GroupHeaderCalm';

const CALM = { silent: SilentHeader, minimal: MinimalHeader, office: OfficeHeader, classic: ClassicHeader };

interface Props<K extends string> {
  name: string;
  type: GroupType;
  /** "20 – 26 Dec, 6 people" */
  facts: string;
  /** "₹69,600.00" */
  spent: string;
  archived: boolean;
  tabs: { key: K; label: string; badge?: number }[];
  tab: K;
  onTab: (k: K) => void;
  /** Chat needs the room: title and tabs only. */
  compact?: boolean;
}

export function GroupHeader<K extends string>(p: Props<K>) {
  const t = useTheme();
  const facts = `${p.archived ? 'Archived · ' : ''}${p.facts}`;
  const back = (color: string) => <IconButton icon="arrow-left" label="Go back" color={color} onPress={goBack} />;
  const tabs = <Segmented options={p.tabs} value={p.tab} onChange={p.onTab} onHeader />;

  if (t.look === 'bahi')
    return (
      <View style={{ backgroundColor: t.header }}>
        <View style={{ paddingHorizontal: 22, paddingVertical: p.compact ? 8 : 18, marginBottom: p.compact ? 0 : space.sm }}>
          <Stitches rings={p.compact ? 1 : 2} inset={p.compact ? 3 : 6} gap={7} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {back(t.headerText)}
            <T variant="h1" header numberOfLines={1} color={t.headerText} style={{ flex: 1, fontSize: p.compact ? 22 : 29 }}>
              {p.name}
            </T>
          </View>
          {p.compact ? null : (
            <View style={{ paddingLeft: 46 }}>
              <T color={t.headerMuted}>{facts}</T>
              <T color={t.headerText} style={{ fontWeight: '600' }}>
                {p.spent} spent
              </T>
            </View>
          )}
        </View>
        <View style={{ paddingHorizontal: 10 }}>{tabs}</View>
      </View>
    );

  if (t.look === 'station')
    return (
      <View style={{ backgroundColor: t.header, paddingTop: 4 }}>
        <View style={{ marginHorizontal: 14, marginBottom: space.md, borderWidth: 3, borderColor: '#131313', borderRadius: 8, paddingVertical: p.compact ? 2 : 6 }}>
          <Bolts color="#131313" />
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12 }}>
            {back(t.headerText)}
            <T variant="h1" header fit color={t.headerText} style={{ flex: 1, textAlign: 'center', paddingRight: 42, fontSize: p.compact ? 28 : 40 }}>
              {p.name}
            </T>
          </View>
          {p.compact ? null : (
            <T variant="h3" color={t.headerText} style={{ textAlign: 'center', paddingHorizontal: space.md }}>
              {facts}, {p.spent} spent
            </T>
          )}
        </View>
        {tabs}
      </View>
    );

  if (t.look !== 'faces') {
    const Calm = CALM[t.look];
    return <Calm name={p.name} facts={facts} spent={p.spent} compact={p.compact} tabs={tabs} />;
  }

  if (p.compact)
    return (
      <View style={{ backgroundColor: t.header, paddingHorizontal: space.lg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginLeft: -10 }}>
          {back(t.headerText)}
          <T variant="h2" header numberOfLines={1} style={{ flex: 1 }}>
            {p.name}
          </T>
        </View>
        {tabs}
      </View>
    );
  return (
    <View>
      <StatusBar style="light" />
      <GroupCover type={p.type}>
        <View style={{ marginLeft: 6 }}>{back('#FFFFFF')}</View>
        <View style={{ paddingHorizontal: space.lg + 2 }}>
          <T variant="h1" header numberOfLines={1} color="#FFFFFF">
            {p.name}
          </T>
          <T color="#FFFFFF" style={{ fontWeight: '600' }}>
            {p.spent} spent
          </T>
          <T color="#FFFFFF">{facts}</T>
        </View>
      </GroupCover>
      <View style={{ paddingHorizontal: space.lg, paddingTop: space.sm }}>{tabs}</View>
    </View>
  );
}
