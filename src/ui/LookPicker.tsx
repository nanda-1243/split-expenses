/** Three small live previews to choose from. Drawn with each look's own colours and typefaces. */
import { Pressable, Text, useColorScheme, View } from 'react-native';
import { getDb } from '../db/client';
import { hapticSelection } from '../lib/haptics';
import { Stitches } from './Cloth';
import { T } from './components';
import { Icon } from './Icon';
import { chooseLook, LOOK_INFO, LOOKS, type Look } from './look';
import { PEOPLE_COLORS } from './palette';
import { space, themeFor, useTheme } from './theme';

const ROWS: [string, string, boolean][] = [
  ['Asha', '+900', false],
  ['Ravi', '−2,300', true],
];

export function LookPicker() {
  const t = useTheme();
  return (
    <View accessibilityRole="radiogroup" style={{ gap: space.md }}>
      {LOOKS.map((look) => {
        const on = t.look === look;
        const info = LOOK_INFO[look];
        return (
          <Pressable
            key={look}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={`${info.name}. ${info.line}`}
            onPress={() => {
              hapticSelection();
              chooseLook(getDb().db, look);
            }}
            style={{ borderRadius: 14, borderWidth: on ? 3 : 1, borderColor: on ? t.primary : t.inputBorder, padding: on ? 0 : 2, overflow: 'hidden' }}
          >
            <Preview look={look} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md }}>
              <View style={{ flex: 1 }}>
                <T variant="h3">{info.name}</T>
                <T variant="small" muted>
                  {info.line}
                </T>
              </View>
              {on ? <Icon name="check" size={26} bold color={t.primary} /> : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

function Preview({ look }: { look: Look }) {
  const p = themeFor(look, useColorScheme() === 'dark');
  const faces = look === 'faces';
  return (
    <View style={{ height: 122, flexDirection: 'row', backgroundColor: p.bg, borderBottomWidth: 1, borderBottomColor: p.border }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ width: '48%', backgroundColor: p.header, alignItems: faces ? 'flex-start' : 'center', justifyContent: 'center', paddingHorizontal: faces ? 14 : 18 }}>
        {look === 'bahi' ? <Stitches rings={2} inset={5} gap={6} radius={9} /> : null}
        <View
          style={
            look === 'bahi'
              ? { backgroundColor: '#FFE9A8', paddingHorizontal: 12, paddingVertical: 4, alignItems: 'center' }
              : look === 'station'
                ? { borderWidth: 2, borderColor: '#131313', borderRadius: 6, paddingHorizontal: 14, alignItems: 'center' }
                : undefined
          }
        >
          <Text style={{ fontFamily: p.face.regular, fontSize: 12, color: look === 'bahi' ? '#5B0A10' : p.headerText }}>You will get back</Text>
          <Text style={{ fontFamily: p.display, fontSize: look === 'station' ? 42 : 32, lineHeight: look === 'station' ? 48 : 40, color: look === 'bahi' ? '#7D0B12' : p.headerText, letterSpacing: faces ? -1 : 0 }}>₹290</Text>
        </View>
      </View>
      <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 12, backgroundColor: look === 'station' ? '#131313' : p.bg }}>
        {ROWS.map(([name, amount, owe], i) => (
          <View key={name} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 38, borderBottomWidth: faces ? 0 : 1, borderBottomColor: look === 'station' ? '#45443C' : p.border }}>
            {faces ? (
              <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: PEOPLE_COLORS[i + 1], alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: p.face.bold, fontSize: 12, color: '#FFFFFF' }}>{name[0]}</Text>
              </View>
            ) : null}
            <Text style={{ flex: 1, fontFamily: look === 'station' ? 'AnekLatinCondensed-Bold' : p.face.semibold, fontSize: look === 'station' ? 18 : 14.5, color: look === 'station' ? '#FFFFFF' : p.text }}>{name}</Text>
            <Text style={{ fontFamily: look === 'station' ? 'AnekLatinCondensed-Bold' : p.face.semibold, fontSize: look === 'station' ? 18 : 14.5, color: look === 'station' ? (owe ? '#FF938B' : '#7FE3A4') : owe ? p.owe : p.owed }}>{amount}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}
