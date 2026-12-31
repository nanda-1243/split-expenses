/** The group page's header in the four quiet looks. Same words and controls as in GroupHeader.tsx. */
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { goBack } from '../../lib/nav';
import { IconButton, T } from '../../ui/components';
import { DoubleRule, Ornament } from '../../ui/Rules';
import { font, space, useTheme } from '../../ui/theme';

export interface CalmHeaderProps {
  name: string;
  facts: string;
  spent: string;
  compact?: boolean;
  tabs: ReactNode;
}

function Back() {
  return <IconButton icon="arrow-left" label="Go back" color={useTheme().headerText} onPress={goBack} />;
}

/** Name on one line beside the back arrow, for the chat. */
function OneLine({ name, tabs, children }: { name: string; tabs: ReactNode; children?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ backgroundColor: t.header, paddingHorizontal: space.lg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginLeft: -10 }}>
        <Back />
        <T variant="h2" header numberOfLines={1} color={t.headerText} style={{ flex: 1 }}>
          {name}
        </T>
      </View>
      {children}
      {tabs}
    </View>
  );
}

export function SilentHeader({ name, facts, spent, compact, tabs }: CalmHeaderProps) {
  const t = useTheme();
  if (compact) return <OneLine name={name} tabs={tabs} />;
  return (
    <View style={{ backgroundColor: t.header, paddingHorizontal: space.lg, paddingBottom: space.xs }}>
      <View style={{ marginLeft: -10, height: 34 }}>
        <Back />
      </View>
      <View style={{ alignItems: 'center', paddingBottom: space.lg, gap: 1 }}>
        <T variant="h1" header numberOfLines={1}>
          {name}
        </T>
        <T variant="small" muted>
          {facts}
        </T>
        <T style={{ marginTop: 4 }}>{spent} spent</T>
      </View>
      {tabs}
    </View>
  );
}

export function MinimalHeader({ name, facts, spent, compact, tabs }: CalmHeaderProps) {
  const t = useTheme();
  if (compact) return <OneLine name={name} tabs={tabs} />;
  return (
    <View style={{ backgroundColor: t.header, paddingHorizontal: space.lg }}>
      <View style={{ marginLeft: -10 }}>
        <Back />
      </View>
      <T variant="h1" header numberOfLines={1} style={{ marginTop: space.sm, marginLeft: -1 }}>
        {name}
      </T>
      <T muted style={{ marginTop: 2 }}>
        {facts}
      </T>
      <T style={{ marginBottom: space.lg }}>{spent} spent</T>
      {tabs}
    </View>
  );
}

export function OfficeHeader({ name, facts, spent, compact, tabs }: CalmHeaderProps) {
  const t = useTheme();
  if (compact) return <OneLine name={name} tabs={tabs} />;
  return (
    <View style={{ backgroundColor: t.header, paddingHorizontal: space.lg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginLeft: -10 }}>
        <Back />
        <T variant="h1" header numberOfLines={1} color={t.headerText} style={{ flex: 1 }}>
          {name}
        </T>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.md, marginTop: 2, marginBottom: space.sm }}>
        <T variant="small" color={t.headerMuted} style={{ flex: 1, paddingBottom: 2 }}>
          {facts}
        </T>
        <T variant="h2" color={t.headerText} style={{ ...font.money, maxWidth: 210 }} fit>
          {spent} spent
        </T>
      </View>
      {tabs}
    </View>
  );
}

export function ClassicHeader({ name, facts, spent, compact, tabs }: CalmHeaderProps) {
  const t = useTheme();
  if (compact)
    return (
      <OneLine name={name} tabs={tabs}>
        <DoubleRule />
      </OneLine>
    );
  return (
    <View style={{ backgroundColor: t.header, paddingHorizontal: space.lg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginLeft: -10, paddingRight: 32 }}>
        <Back />
        <T variant="h1" header fit color={t.headerText} style={{ flex: 1, textAlign: 'center' }}>
          {name}
        </T>
      </View>
      <T muted style={{ textAlign: 'center' }}>
        {facts}
      </T>
      <Ornament style={{ marginVertical: 5 }} />
      <T variant="h3" style={{ textAlign: 'center', marginBottom: space.md }}>
        {spent} spent
      </T>
      <DoubleRule />
      {tabs}
      <View style={{ height: 1, backgroundColor: t.border }} />
    </View>
  );
}
