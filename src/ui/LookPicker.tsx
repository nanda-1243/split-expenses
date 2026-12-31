/** Small live previews to choose from, two to a row. Drawn with each look's own colours and typefaces. */
import type { ReactNode } from 'react';
import { Pressable, Text, useColorScheme, View, type TextStyle } from 'react-native';
import { getDb } from '../db/client';
import { hapticSelection } from '../lib/haptics';
import { Stitches } from './Cloth';
import { T } from './components';
import { Icon } from './Icon';
import { chooseLook, LOOK_INFO, LOOKS, type Look } from './look';
import { PEOPLE_COLORS } from './palette';
import { space, themeFor, useTheme, type Theme } from './theme';

const ROWS: [string, string, boolean][] = [
  ['Asha', '+900', false],
  ['Ravi', '−610', true],
];
const HEAD = 92;
const ROW = 27;

export function LookPicker() {
  const t = useTheme();
  return (
    <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5 }}>
      {LOOKS.map((look) => {
        const on = t.look === look;
        const info = LOOK_INFO[look];
        return (
          <View key={look} style={{ width: '50%', padding: on ? 3 : 5 }}>
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={`${info.name}. ${info.line}`}
              onPress={() => {
                hapticSelection();
                chooseLook(getDb().db, look);
              }}
              style={{ flexGrow: 1, borderRadius: 14, borderWidth: on ? 3 : 1, borderColor: on ? t.primary : t.inputBorder, overflow: 'hidden' }}
            >
              <Preview look={look} />
              <View style={{ paddingHorizontal: 10, paddingTop: space.sm, paddingBottom: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <T variant="h3" numberOfLines={1} style={{ flex: 1 }}>
                    {info.name}
                  </T>
                  {on ? <Icon name="check" size={20} bold color={t.primary} /> : null}
                </View>
                <T variant="small" muted>
                  {info.line}
                </T>
              </View>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

function Preview({ look }: { look: Look }) {
  const p = themeFor(look, useColorScheme() === 'dark');
  return (
    <View style={{ height: HEAD + 2 * ROW + 14, backgroundColor: p.bg, borderBottomWidth: 1, borderBottomColor: p.border, overflow: 'hidden' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {PREVIEWS[look](p)}
    </View>
  );
}

// ------------------------------------------------------------------ the pieces a preview is made of
const amount = (p: Theme, size: number, own?: TextStyle) => <Text style={{ fontFamily: p.display, fontSize: size, lineHeight: size * 1.24, color: p.headerText, ...own }}>₹290</Text>;
const words = (p: Theme, own?: TextStyle) => <Text style={{ fontFamily: p.face.regular, fontSize: 11, lineHeight: 15, color: p.headerText, ...own }}>You will get back</Text>;
const head = (p: Theme, children: ReactNode, left?: boolean) => (
  <View style={{ height: HEAD, backgroundColor: p.header, alignItems: left ? 'flex-start' : 'center', justifyContent: 'center', paddingHorizontal: 14 }}>{children}</View>
);
interface RowLook {
  size?: number;
  face?: string;
  text?: string;
  get?: string;
  give?: string;
  line?: string;
  before?: (name: string, i: number) => ReactNode;
  between?: ReactNode;
}
const rows = (p: Theme, o: RowLook = {}) =>
  ROWS.map(([name, sum, owe], i) => {
    const word: TextStyle = { fontFamily: o.face ?? p.face.semibold, fontSize: o.size ?? 12.5, color: o.text ?? p.text };
    return (
      <View key={name} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: ROW, borderBottomWidth: o.line && !i ? 1 : 0, borderBottomColor: o.line }}>
        {o.before?.(name, i)}
        <Text style={word}>{name}</Text>
        {o.between ?? <View style={{ flex: 1 }} />}
        <Text style={{ ...word, color: owe ? (o.give ?? p.owe) : (o.get ?? p.owed) }}>{sum}</Text>
      </View>
    );
  });

const PREVIEWS: Record<Look, (p: Theme) => ReactNode> = {
  bahi: (p) => (
    <>
      {head(
        p,
        <>
          <Stitches rings={2} inset={5} gap={5} radius={9} />
          <View style={{ backgroundColor: '#FFE9A8', paddingHorizontal: 12, paddingVertical: 2, alignItems: 'center' }}>
            {words(p, { color: '#5B0A10' })}
            {amount(p, 28, { color: '#7D0B12' })}
          </View>
        </>,
      )}
      <View style={{ paddingHorizontal: 12, paddingTop: 5 }}>{rows(p, { line: p.border })}</View>
    </>
  ),
  station: (p) => (
    <>
      {head(
        p,
        <View style={{ borderWidth: 2, borderColor: '#131313', borderRadius: 6, paddingHorizontal: 16, alignItems: 'center' }}>
          {words(p, { marginTop: 3 })}
          {amount(p, 38, { lineHeight: 42 })}
        </View>,
      )}
      <View style={{ flex: 1, backgroundColor: '#131313', paddingHorizontal: 12, paddingTop: 5 }}>{rows(p, { size: 16, face: 'AnekLatinCondensed-Bold', text: '#FFFFFF', get: '#7FE3A4', give: '#FF938B', line: '#45443C' })}</View>
    </>
  ),
  faces: (p) => (
    <>
      {head(
        p,
        <>
          {words(p)}
          {amount(p, 38, { letterSpacing: -1.2 })}
        </>,
        true,
      )}
      <View style={{ paddingHorizontal: 12, paddingTop: 5 }}>
        {rows(p, {
          before: (name, i) => (
            <View style={{ width: 21, height: 21, borderRadius: 11, backgroundColor: PEOPLE_COLORS[i + 1], alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: p.face.bold, fontSize: 10.5, color: '#FFFFFF' }}>{name[0]}</Text>
            </View>
          ),
        })}
      </View>
    </>
  ),
  silent: (p) => (
    <>
      {head(
        p,
        <View style={{ width: 86, height: 86, borderRadius: 43, backgroundColor: p.panel, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: p.face.regular, fontSize: 9, lineHeight: 12, color: p.textMuted }}>You will get back</Text>
          {amount(p, 27)}
        </View>,
      )}
      <View style={{ marginHorizontal: 8, marginTop: 2, paddingHorizontal: 11, backgroundColor: p.panel, borderRadius: 13 }}>{rows(p, { face: p.face.regular })}</View>
    </>
  ),
  minimal: (p) => (
    <>
      {head(
        p,
        <>
          {words(p, { color: p.textMuted })}
          {amount(p, 40, { letterSpacing: -1.8, marginLeft: -2 })}
        </>,
        true,
      )}
      <View style={{ marginHorizontal: 14, paddingTop: 5, borderTopWidth: 1, borderTopColor: p.border }}>{rows(p, { face: p.face.regular, size: 12, line: p.border })}</View>
    </>
  ),
  office: (p) => (
    <>
      {head(
        p,
        <View style={{ paddingBottom: 14 }}>
          {words(p, { color: p.headerMuted })}
          {amount(p, 29, { letterSpacing: -0.5 })}
        </View>,
        true,
      )}
      <View style={{ marginHorizontal: 10, marginTop: -11, paddingHorizontal: 9, backgroundColor: p.card, borderWidth: 1, borderColor: p.panelBorder, borderRadius: 6 }}>{rows(p, { size: 12, line: p.border })}</View>
    </>
  ),
  classic: (p) => (
    <>
      {head(
        p,
        <>
          {words(p, { fontSize: 13, color: p.text })}
          {amount(p, 37, { color: p.title, lineHeight: 42 })}
          <View style={{ position: 'absolute', left: 12, right: 12, bottom: 2, height: 2, backgroundColor: p.title }} />
          <View style={{ position: 'absolute', left: 12, right: 12, bottom: -1, height: 1, backgroundColor: p.panelBorder }} />
        </>,
      )}
      <View style={{ paddingHorizontal: 12, paddingTop: 5 }}>{rows(p, { size: 14, between: <View style={{ flex: 1, height: 1, marginTop: 8, backgroundColor: p.border }} /> })}</View>
    </>
  ),
};
