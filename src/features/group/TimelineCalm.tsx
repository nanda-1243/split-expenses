/** The group's bills and payments in the four quiet looks. Same entries, order and taps as in Timeline.tsx. */
import { format, parseISO } from 'date-fns';
import { Pressable, View } from 'react-native';
import { Labelled, T } from '../../ui/components';
import { iconFor } from '../../ui/glyphs';
import { Icon } from '../../ui/Icon';
import { Leader } from '../../ui/Rules';
import { font, space, useTheme } from '../../ui/theme';
import { isPayment, label, Mine, money, type TimelineEntry, type TimelineProps as Props } from './timelineKit';

const thisYear = () => String(new Date().getFullYear());
const dayHeading = (iso: string) => format(parseISO(iso), iso.startsWith(thisYear()) ? 'EEEE d MMMM' : 'EEEE d MMMM yyyy');
const shortDay = (iso: string) => format(parseISO(iso), iso.startsWith(thisYear()) ? 'd MMM' : 'd MMM yyyy');
const press = (e: TimelineEntry) => ({ onPress: e.onPress, accessibilityRole: 'button' as const, accessibilityLabel: label(e) });

/** "Asha paid ₹2,640 · from the kitty", with the date in front where there is no heading above. */
const facts = (e: TimelineEntry, date: boolean) => [date ? shortDay(e.date) : '', `${e.who}${isPayment(e) ? '' : ` ${money(Math.abs(e.amountMinor), e.currency)}`}`, e.note].filter(Boolean).join(' · ');

/** Entries of one day together. Sorted by amount, they are one run and each line has its own date. */
function days(entries: TimelineEntry[], byDate: boolean): { date: string | null; key: string; entries: TimelineEntry[] }[] {
  if (!byDate) return [{ date: null, key: 'all', entries }];
  const out: { date: string; key: string; entries: TimelineEntry[] }[] = [];
  for (const e of entries) {
    const last = out[out.length - 1];
    if (last && last.date === e.date) last.entries.push(e);
    else out.push({ date: e.date, key: e.id, entries: [e] });
  }
  return out;
}

// ------------------------------------------------------------------ Silent: a soft block for each day
export function SilentTimeline({ entries, byDate = true }: Props) {
  const t = useTheme();
  return (
    <View style={{ gap: space.md, marginTop: space.xs }}>
      {days(entries, byDate).map((d) => (
        <View key={d.key}>
          {d.date ? (
            <T variant="small" muted style={{ marginLeft: space.lg, marginBottom: 5 }}>
              {dayHeading(d.date)}
            </T>
          ) : null}
          <View style={{ backgroundColor: t.card, borderRadius: t.radius.lg, paddingHorizontal: space.lg, paddingVertical: 6 }}>
            {d.entries.map((e) => {
              const icon = iconFor(e.emoji);
              return (
                <Pressable key={e.id} {...press(e)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 58, opacity: pressed ? 0.6 : 1 })}>
                  {icon ? <Icon name={icon} color={t.textMuted} /> : <Labelled text={e.emoji} />}
                  <View style={{ flex: 1 }}>
                    <T numberOfLines={2}>{e.title}</T>
                    <T variant="small" muted>
                      {facts(e, !byDate)}
                    </T>
                  </View>
                  <View style={{ maxWidth: 104 }}>
                    <Mine e={e} />
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );
}

// ------------------------------------------------------------------ Minimal: a day number, then the lines
export function MinimalTimeline({ entries, byDate = true }: Props) {
  const t = useTheme();
  return (
    <View style={{ borderBottomWidth: 1, borderBottomColor: t.border }}>
      {entries.map((e, i) => {
        const newDay = !byDate || !i || entries[i - 1].date !== e.date;
        const newMonth = !byDate || !i || entries[i - 1].date.slice(0, 7) !== e.date.slice(0, 7);
        return (
          <Pressable key={e.id} {...press(e)} style={({ pressed }) => ({ flexDirection: 'row', minHeight: 62, paddingVertical: 10, borderTopWidth: newDay ? 1 : 0, borderTopColor: t.border, opacity: pressed ? 0.6 : 1 })}>
            <View style={{ width: 52 }}>
              {newDay ? (
                <>
                  <T variant="h1" style={{ fontSize: 24, letterSpacing: -0.6 }}>
                    {format(parseISO(e.date), 'd')}
                  </T>
                  <T variant="small" muted>
                    {format(parseISO(e.date), newMonth ? 'MMM' : 'EEE')}
                  </T>
                </>
              ) : null}
            </View>
            <View style={{ flex: 1, paddingRight: 8, paddingTop: 2 }}>
              <T numberOfLines={2}>{e.title}</T>
              <T variant="small" muted>
                {facts(e, false)}
              </T>
            </View>
            <View style={{ maxWidth: 104, paddingTop: 2 }}>
              <Mine e={e} variant="body" />
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

// ------------------------------------------------------------------ Professional: a statement table
const DATE_W = 48;
const BILL_W = 70;
const MINE_W = 74;

export function OfficeTimeline({ entries, byDate = true }: Props) {
  const t = useTheme();
  return (
    <View style={{ backgroundColor: t.card, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.panelBorder, overflow: 'hidden' }}>
      <View style={{ flexDirection: 'row', paddingHorizontal: space.md, paddingVertical: 7, backgroundColor: t.chip }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <T variant="caption" muted style={{ width: DATE_W }}>
          Date
        </T>
        <T variant="caption" muted style={{ flex: 1 }}>
          Details
        </T>
        <T variant="caption" muted style={{ width: BILL_W, textAlign: 'right' }}>
          Bill
        </T>
        <T variant="caption" muted style={{ width: MINE_W, textAlign: 'right' }}>
          You
        </T>
      </View>
      {entries.map((e, i) => (
        <Pressable key={e.id} {...press(e)} style={({ pressed }) => ({ flexDirection: 'row', paddingHorizontal: space.md, paddingVertical: 9, borderTopWidth: 1, borderTopColor: t.border, backgroundColor: pressed ? t.chip : t.card })}>
          <View style={{ width: DATE_W, paddingTop: 1 }}>
            {byDate && i && entries[i - 1].date === e.date ? null : (
              <T variant="small" muted style={font.money}>
                {format(parseISO(e.date), 'd MMM')}
              </T>
            )}
          </View>
          <View style={{ flex: 1, paddingRight: 6 }}>
            <T variant="h3" numberOfLines={2}>
              {e.title}
            </T>
            <T variant="small" muted>
              {e.who}
              {e.note ? ` · ${e.note}` : ''}
            </T>
          </View>
          <T fit muted style={{ width: BILL_W, textAlign: 'right', ...font.money }}>
            {money(e.amountMinor, e.currency)}
          </T>
          <View style={{ width: MINE_W, paddingLeft: 6 }}>
            {/* The Bill column next to it has a payment's amount already. */}
            {isPayment(e) ? null : <Mine e={e} />}
          </View>
        </Pressable>
      ))}
    </View>
  );
}

// ------------------------------------------------------------------ Classic: a printed list, dots to each amount
export function ClassicTimeline({ entries, byDate = true }: Props) {
  const t = useTheme();
  const line = <View style={{ flex: 1, height: 1, backgroundColor: t.panelBorder }} />;
  return (
    <View>
      {days(entries, byDate).map((d) => (
        <View key={d.key} style={{ marginBottom: space.sm }}>
          {d.date ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.xs, marginBottom: 2 }}>
              {line}
              <T variant="small" color={t.title}>
                {dayHeading(d.date)}
              </T>
              {line}
            </View>
          ) : null}
          {d.entries.map((e) => (
            <Pressable key={e.id} {...press(e)} style={({ pressed }) => ({ paddingVertical: 6, minHeight: 56, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
                <T variant="h3" numberOfLines={2} style={{ flexShrink: 1 }}>
                  {e.title}
                </T>
                <Leader />
                <View style={{ maxWidth: 110 }}>
                  <Mine e={e} />
                </View>
              </View>
              <T variant="small" muted>
                {facts(e, !byDate)}
              </T>
            </Pressable>
          ))}
        </View>
      ))}
    </View>
  );
}
