/** "Paid by" and "split equally between" in the add-expense form, in the look's form. */
import { Pressable, View } from 'react-native';
import { hapticSelection } from '../../lib/haptics';
import { Avatar, Chip, T } from '../../ui/components';
import { Icon } from '../../ui/Icon';
import { usePeopleColors } from '../../ui/peopleColors';
import { font, space, useTheme } from '../../ui/theme';

export interface PersonOption {
  id: string;
  name: string;
}

export function PayerPicker({ people, value, onChange }: { people: PersonOption[]; value: string; onChange: (id: string) => void }) {
  const t = useTheme();
  const colorOf = usePeopleColors();
  if (!t.form.people)
    return (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {people.map((p) => (
          <Chip key={p.id} label={p.name} active={value === p.id} onPress={() => onChange(p.id)} />
        ))}
      </View>
    );
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
      {people.map((p) => {
        const on = value === p.id;
        return (
          <Pressable
            key={p.id}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={p.name}
            onPress={() => {
              hapticSelection();
              onChange(p.id);
            }}
            style={{ width: 62, alignItems: 'center', paddingVertical: 6 }}
          >
            <View style={{ borderWidth: 3, borderColor: on ? t.text : 'transparent', borderRadius: 30, padding: 2.5, opacity: on ? 1 : 0.55 }}>
              <Avatar name={p.name} size={46} color={colorOf(p.id)} />
            </View>
            <T variant="small" numberOfLines={1} style={{ fontWeight: on ? '700' : '400' }}>
              {p.name}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}

export function EqualSplit({ people, included, shareText, onToggle }: { people: PersonOption[]; included: (id: string) => boolean; shareText: (id: string) => string; onToggle: (id: string) => void }) {
  const t = useTheme();
  const colorOf = usePeopleColors();
  const toggle = (id: string) => () => {
    hapticSelection();
    onToggle(id);
  };
  const a11y = (p: PersonOption) => ({ accessibilityRole: 'checkbox' as const, accessibilityState: { checked: included(p.id) }, accessibilityLabel: `${p.name}, ${included(p.id) ? shareText(p.id) : 'not in this one'}`, onPress: toggle(p.id) });

  // Names in a list with a tick, unless the look has tiles of its own (seats, or everyone's colour).
  if (t.look !== 'station' && !t.form.people)
    return (
      <View style={t.form.list === 'sheet' ? { backgroundColor: t.card, borderRadius: t.radius.lg, borderWidth: t.form.block.line, borderColor: t.panelBorder, paddingHorizontal: space.lg, paddingVertical: t.rule ? 0 : space.xs } : { borderTopWidth: 1, borderTopColor: t.border }}>
        {people.map((p, i) => (
          <Pressable key={p.id} {...a11y(p)} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44, borderBottomWidth: t.form.list === 'sheet' ? (i < people.length - 1 ? t.rule : 0) : 1, borderBottomColor: t.border }}>
            <View style={{ width: 24 }}>{included(p.id) ? <Icon name="check" bold color={t.primary} /> : null}</View>
            <T variant="h3" muted={!included(p.id)} style={{ flex: 1 }}>
              {p.name}
            </T>
            <T variant="h3" muted={!included(p.id)} style={font.money}>
              {included(p.id) ? shareText(p.id) : '–'}
            </T>
          </Pressable>
        ))}
      </View>
    );

  // Train seats, or a strip of everyone's colours: 3 (or up to 6) to a row.
  const station = t.look === 'station';
  const perRow = station ? 3 : people.length <= 4 ? people.length : people.length <= 6 ? 3 : 4;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -3 }}>
      {people.map((p) => {
        const on = included(p.id);
        const fg = on ? '#FFFFFF' : t.textMuted;
        return (
          <View key={p.id} style={{ width: `${100 / perRow}%`, padding: 3 }}>
            <Pressable
              {...a11y(p)}
              style={{
                minHeight: 74,
                alignItems: 'center',
                justifyContent: 'center',
                paddingHorizontal: 4,
                paddingBottom: station ? 8 : 0,
                backgroundColor: on ? (station ? '#0A733A' : colorOf(p.id)) : 'transparent',
                borderWidth: 2,
                borderStyle: on ? 'solid' : 'dashed',
                borderColor: on ? (station ? '#0A733A' : colorOf(p.id)) : t.inputBorder,
                borderRadius: station ? 9 : 13,
                overflow: 'hidden',
              }}
            >
              <T variant="small" numberOfLines={1} color={fg} style={{ fontWeight: '600' }}>
                {p.name}
              </T>
              <T variant={station ? 'h2' : 'h3'} fit color={fg} style={font.money}>
                {on ? shareText(p.id) : 'Out'}
              </T>
              {station && on ? <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 7, backgroundColor: '#064E27' }} /> : null}
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}
