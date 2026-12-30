/**
 * The group's bills and payments, newest first: a ruled ledger (Bahi), a route with a stop per day
 * (Station), or who-paid faces under day headings (Faces). Which entries, and what a tap does, is
 * decided by ExpensesTab.
 */
import { format, parseISO } from 'date-fns';
import { Pressable, View } from 'react-native';
import { formatMoney } from '../../domain/money';
import { Avatar, Labelled, T } from '../../ui/components';
import { Icon } from '../../ui/Icon';
import { iconFor } from '../../ui/glyphs';
import { usePeopleColors } from '../../ui/peopleColors';
import { font, space, useTheme } from '../../ui/theme';

export interface Entry {
  key: string;
  date: string; // YYYY-MM-DD
  title: string;
  /** "Asha paid", "You got back", "UPI payment" */
  who: string;
  /** After who: an expense's time ("9:30 pm"), or what a tap on a payment does ("tap to delete"). */
  note?: string;
  amountMinor: number;
  currency: string;
  /** What it means for me: + lent, - borrowed, 0 not involved. null for payments and deposits. */
  mineMinor: number | null;
  mineWords: string;
  emoji: string;
  /** Whose face goes with it. */
  person: { id: string; name: string } | null;
  onPress: () => void;
}

const money = (minor: number, currency: string) => formatMoney(minor, currency).replace(/\.00$/, '').replace(/^-/, '−');
/** Signed, without the currency sign when the column is narrow. */
const signed = (minor: number, currency: string) => `${minor < 0 ? '−' : '+'}${money(Math.abs(minor), currency)}`;
const label = (e: Entry) => `${e.title}, ${format(parseISO(e.date), 'd MMMM')}, ${e.who} ${formatMoney(Math.abs(e.amountMinor), e.currency)}, ${e.mineMinor ? `${e.mineWords} ${formatMoney(Math.abs(e.mineMinor), e.currency)}` : e.mineWords}${e.note ? `, ${e.note}` : ''}`;

export function Timeline({ entries }: { entries: Entry[] }) {
  const t = useTheme();
  return t.look === 'bahi' ? <Ledger entries={entries} /> : t.look === 'station' ? <Route entries={entries} /> : <ByDay entries={entries} />;
}

function Mine({ e, variant = 'h3' }: { e: Entry; variant?: 'h2' | 'h3' }) {
  const t = useTheme();
  if (!e.mineMinor)
    return (
      <T variant="small" muted style={{ textAlign: 'right' }}>
        {e.mineWords}
      </T>
    );
  return (
    <T variant={variant} fit color={e.mineMinor < 0 ? t.owe : t.owed} style={{ textAlign: 'right', ...font.money }}>
      {signed(e.mineMinor, e.currency)}
    </T>
  );
}

function Ledger({ entries }: { entries: Entry[] }) {
  const t = useTheme();
  const red = t.dark ? '#7A4046' : '#DD8F8F';
  const months = new Set(entries.map((e) => e.date.slice(0, 7))).size > 1;
  const rule = (right: number) => <View style={{ position: 'absolute', top: 0, bottom: 0, right, width: 1, backgroundColor: red }} />;
  return (
    <View style={{ marginHorizontal: -space.lg, borderTopWidth: 1, borderBottomWidth: 1, borderColor: t.border }}>
      <View style={{ position: 'absolute', top: 0, bottom: 0, left: 54, width: 4, borderLeftWidth: 1, borderRightWidth: 1, borderColor: red }} />
      {rule(178)}
      {rule(92)}
      <View style={{ flexDirection: 'row', paddingHorizontal: space.lg, paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: t.border }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <T variant="small" muted style={{ width: 52 }}>
          Date
        </T>
        <T variant="small" muted style={{ flex: 1 }}>
          Entry
        </T>
        <T variant="small" muted style={{ width: 78, textAlign: 'right' }}>
          Bill
        </T>
        <T variant="small" muted style={{ width: 84, textAlign: 'right' }}>
          You
        </T>
      </View>
      {entries.map((e, i) => (
        <Pressable
          key={e.key}
          onPress={e.onPress}
          accessibilityRole="button"
          accessibilityLabel={label(e)}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: space.lg, paddingVertical: 8, borderBottomWidth: i < entries.length - 1 ? 1 : 0, borderBottomColor: t.border, backgroundColor: pressed ? t.chip : 'transparent' })}
        >
          <View style={{ width: 52 }}>
            {i && entries[i - 1].date === e.date ? null : (
              <>
                <T variant="h3" color={t.owe} style={font.money}>
                  {format(parseISO(e.date), 'd')}
                </T>
                {months || i === 0 ? (
                  <T variant="small" muted>
                    {format(parseISO(e.date), 'MMM')}
                  </T>
                ) : null}
              </>
            )}
          </View>
          <View style={{ flex: 1, paddingRight: 8 }}>
            <T variant="h3" numberOfLines={2}>
              {e.title}
            </T>
            <T variant="small" muted>
              {e.who}
              {e.note ? ` · ${e.note}` : ''}
            </T>
          </View>
          <T fit muted style={{ width: 78, textAlign: 'right', ...font.money }}>
            {money(e.amountMinor, e.currency)}
          </T>
          <View style={{ width: 84, paddingLeft: 6 }}>
            <Mine e={e} />
          </View>
        </Pressable>
      ))}
    </View>
  );
}

// Station look: a date column, then a column with the stops. The track runs through the stops' centre.
const DATE_W = 40;
const STOP_W = 44;
const TRACK_W = 7;

function Route({ entries }: { entries: Entry[] }) {
  const t = useTheme();
  const track = t.dark ? '#F6F4EA' : '#131313';
  return (
    <View style={{ marginTop: 4 }}>
      <View style={{ position: 'absolute', left: DATE_W + (STOP_W - TRACK_W) / 2, top: 8, bottom: 0, width: TRACK_W, backgroundColor: track }} />
      {entries.map((e, i) => {
        const newDay = !i || entries[i - 1].date !== e.date;
        const newMonth = !i || entries[i - 1].date.slice(0, 7) !== e.date.slice(0, 7);
        return (
          <Pressable key={e.key} onPress={e.onPress} accessibilityRole="button" accessibilityLabel={label(e)} style={({ pressed }) => ({ flexDirection: 'row', minHeight: 64, paddingBottom: 12, opacity: pressed ? 0.6 : 1 })}>
            <View style={{ width: DATE_W, alignItems: 'flex-end' }}>
              {newDay ? (
                <>
                  <T variant="h2" style={{ lineHeight: 27 }}>
                    {format(parseISO(e.date), 'd')}
                  </T>
                  <T variant="small" muted>
                    {format(parseISO(e.date), newMonth ? 'MMM' : 'EEE')}
                  </T>
                </>
              ) : null}
            </View>
            <View style={{ width: STOP_W, alignItems: 'center' }}>
              <View style={newDay ? { width: 23, height: 23, borderRadius: 12, borderWidth: 4, borderColor: track, backgroundColor: '#FFD21C', marginTop: 2 } : { width: 15, height: 15, borderRadius: 8, borderWidth: 3, borderColor: track, backgroundColor: t.bg, marginTop: 6 }} />
            </View>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <T variant="h3" numberOfLines={2}>
                {e.title}
              </T>
              <T variant="small" muted>
                {e.who} {money(Math.abs(e.amountMinor), e.currency)}
                {e.note ? ` · ${e.note}` : ''}
              </T>
            </View>
            <View style={{ width: 92 }}>
              <Mine e={e} variant="h2" />
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

function ByDay({ entries }: { entries: Entry[] }) {
  const t = useTheme();
  const colorOf = usePeopleColors();
  const thisYear = String(new Date().getFullYear());
  return (
    <View>
      {entries.map((e, i) => {
        const icon = iconFor(e.emoji);
        return (
          <View key={e.key}>
            {!i || entries[i - 1].date !== e.date ? (
              <T variant="small" muted style={{ marginTop: i ? space.md : 0, marginBottom: 2 }}>
                {format(parseISO(e.date), e.date.startsWith(thisYear) ? 'EEE d MMMM' : 'EEE d MMMM yyyy')}
              </T>
            ) : null}
            <Pressable onPress={e.onPress} accessibilityRole="button" accessibilityLabel={label(e)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 60, opacity: pressed ? 0.6 : 1 })}>
              {e.person ? (
                <Avatar name={e.person.name} size={42} color={colorOf(e.person.id)} />
              ) : (
                <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: t.chip, alignItems: 'center', justifyContent: 'center' }}>{icon ? <Icon name={icon} /> : <Labelled text={e.emoji} />}</View>
              )}
              <View style={{ flex: 1 }}>
                <T variant="h3" numberOfLines={2}>
                  {e.title}
                </T>
                <T variant="small" muted>
                  {e.who} {money(Math.abs(e.amountMinor), e.currency)}
                  {e.note ? ` · ${e.note}` : ''}
                </T>
              </View>
              <View style={{ maxWidth: 104 }}>
                <Mine e={e} />
              </View>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}
