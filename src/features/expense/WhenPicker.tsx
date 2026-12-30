/**
 * When an expense was: chips for today and yesterday, a calendar for any other day, and the time.
 * The calendar closes on a tap; the time needs Done, because it takes two or three taps to set.
 */
import { format, parseISO } from 'date-fns';
import { useState, type ReactNode } from 'react';
import { Keyboard, Modal, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { monthWeeks, shiftMonth } from '../../domain/calendar';
import { clockAt, formatClock, makeClock } from '../../domain/clock';
import { prettyDate, todayIso, yesterdayIso } from '../../lib/dates';
import { hapticSelection } from '../../lib/haptics';
import { useReducedMotion } from '../../lib/motion';
import { Button, Chip, T } from '../../ui/components';
import { Icon } from '../../ui/Icon';
import { font, space, useTheme } from '../../ui/theme';

const CELL = 44; // touch target
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = Array.from({ length: 12 }, (_, i) => format(new Date(2026, i, 1), 'MMM'));
const FIRST_YEAR = 1970;
const LAST_YEAR = 2100;
const chunks = <X,>(xs: X[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** Leave out `onTime` for things that only have a day, like a payment. */
export function WhenPicker({ date, time = null, onDate, onTime }: { date: string; time?: string | null; onDate: (date: string) => void; onTime?: (time: string | null) => void }) {
  const [open, setOpen] = useState<'date' | 'time' | null>(null);
  const today = todayIso();
  const yesterday = yesterdayIso();
  const other = date !== today && date !== yesterday;
  const close = () => setOpen(null);
  const show = (what: 'date' | 'time') => {
    Keyboard.dismiss(); // the amount may still have it, and it would cover the sheet
    setOpen(what);
  };
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
      <Chip label="Today" active={date === today} onPress={() => onDate(today)} />
      <Chip label="Yesterday" active={date === yesterday} onPress={() => onDate(yesterday)} />
      <Chip
        label={`📅 ${other ? `${format(parseISO(date), 'EEE')} ${prettyDate(date)}` : 'Other day'}`}
        accessibilityLabel={other ? `Date: ${longDate(date)}. Change date` : 'Pick another day'}
        active={other}
        onPress={() => show('date')}
      />
      {onTime ? <Chip label={time ? formatClock(time) : 'Add time'} accessibilityLabel={time ? `Time: ${formatClock(time)}. Change time` : 'Add time'} active={!!time} onPress={() => show('time')} /> : null}
      {/* Mounted only while open, so each opening starts from what's chosen now. */}
      {open === 'date' ? (
        <CalendarSheet
          value={date}
          today={today}
          onClose={close}
          onPick={(d) => {
            onDate(d);
            close();
          }}
        />
      ) : null}
      {onTime && open === 'time' ? (
        <TimeSheet
          value={time}
          offerNow={date === today}
          onClose={close}
          onPick={(v) => {
            onTime(v);
            close();
          }}
        />
      ) : null}
    </View>
  );
}

const longDate = (d: string) => format(parseISO(d), 'EEEE d MMMM yyyy');

function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const t = useTheme();
  const reducedMotion = useReducedMotion();
  return (
    <Modal visible transparent animationType={reducedMotion ? 'none' : 'fade'} onRequestClose={onClose}>
      <Pressable style={{ flex: 1, minHeight: 48, backgroundColor: t.overlay }} onPress={onClose} accessibilityLabel={`Close ${label}`} accessibilityRole="button" />
      {/* The dark area shows behind the sheet's rounded corners too. */}
      <View style={{ flexShrink: 1, backgroundColor: t.overlay }}>
        <SafeAreaView edges={['bottom']} style={{ flexShrink: 1, backgroundColor: t.bg, borderTopLeftRadius: t.radius.lg, borderTopRightRadius: t.radius.lg }}>
          <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ padding: space.lg, width: '100%', maxWidth: 440, alignSelf: 'center' }}>
            {children}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

/** One square of a grid: a day, a month, an hour or minutes. */
function Cell({ text, label, selected, ring, muted, onPress }: { text: string; label: string; selected: boolean; ring?: boolean; muted?: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={() => {
        hapticSelection();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      style={({ pressed }) => ({ flex: 1, height: CELL, padding: 2, opacity: pressed ? 0.6 : 1 })}
    >
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: t.radius.md,
          backgroundColor: selected ? t.selBg : 'transparent',
          borderWidth: selected || ring ? (t.look === 'station' ? 2 : 1.5) : 0,
          borderColor: selected ? t.selBorder : t.primary,
        }}
      >
        <T variant={selected || ring ? 'h3' : 'body'} color={selected ? t.selText : muted ? t.textMuted : t.text} style={font.money}>
          {text}
        </T>
      </View>
    </Pressable>
  );
}

function Step({ dir, label, onPress, disabled }: { dir: 'back' | 'on'; label: string; onPress: () => void; disabled?: boolean }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => ({ width: 48, height: CELL, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.3 : pressed ? 0.6 : 1, transform: [{ rotate: dir === 'back' ? '180deg' : '0deg' }] })}
    >
      <Icon name="caret-right" color={t.primary} bold />
    </Pressable>
  );
}

function CalendarSheet({ value, today, onPick, onClose }: { value: string; today: string; onPick: (d: string) => void; onClose: () => void }) {
  const t = useTheme();
  const [month, setMonth] = useState(value.slice(0, 7));
  const [choosingMonth, setChoosingMonth] = useState(false);
  const year = Number(month.slice(0, 4));
  const title = choosingMonth ? String(year) : format(parseISO(`${month}-01`), 'MMMM yyyy');
  const move = (n: number) => setMonth(shiftMonth(month, choosingMonth ? n * 12 : n));
  const unit = choosingMonth ? 'year' : 'month';
  const canMove = (n: number) => {
    const y = Number(shiftMonth(month, choosingMonth ? n * 12 : n).slice(0, 4));
    return y >= FIRST_YEAR && y <= LAST_YEAR;
  };
  return (
    <Sheet label="calendar" onClose={onClose}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.sm }}>
        <Step dir="back" label={`Previous ${unit}`} onPress={() => move(-1)} disabled={!canMove(-1)} />
        <Pressable
          onPress={() => setChoosingMonth(!choosingMonth)}
          accessibilityRole="button"
          accessibilityLabel={choosingMonth ? `${year}. Back to the days` : `${title}. Choose month and year`}
          accessibilityLiveRegion="polite"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: CELL, paddingHorizontal: space.md }}
        >
          <T variant="h2" color={t.title}>
            {title}
          </T>
          <Icon name="caret-down" size={16} color={t.title} bold />
        </Pressable>
        <Step dir="on" label={`Next ${unit}`} onPress={() => move(1)} disabled={!canMove(1)} />
      </View>
      {choosingMonth ? (
        chunks(MONTHS, 4).map((row, r) => (
          <View key={r} style={{ flexDirection: 'row' }}>
            {row.map((name, i) => {
              const ym = `${month.slice(0, 5)}${String(r * 4 + i + 1).padStart(2, '0')}`;
              return (
                <Cell
                  key={name}
                  text={name}
                  label={`${name} ${year}`}
                  selected={ym === value.slice(0, 7)}
                  ring={ym === today.slice(0, 7)}
                  onPress={() => {
                    setMonth(ym);
                    setChoosingMonth(false);
                  }}
                />
              );
            })}
          </View>
        ))
      ) : (
        <>
          <View style={{ flexDirection: 'row' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {WEEKDAYS.map((d) => (
              <T key={d} variant="small" muted style={{ flex: 1, textAlign: 'center' }}>
                {d}
              </T>
            ))}
          </View>
          {monthWeeks(month).map((week, w) => (
            <View key={w} style={{ flexDirection: 'row' }}>
              {week.map((d, i) =>
                d ? (
                  <Cell key={d} text={String(Number(d.slice(8)))} label={`${longDate(d)}${d === today ? ', today' : ''}`} selected={d === value} ring={d === today} muted={d > today} onPress={() => onPick(d)} />
                ) : (
                  <View key={i} style={{ flex: 1, height: CELL }} />
                ),
              )}
            </View>
          ))}
        </>
      )}
      <Button title="Cancel" variant="ghost" onPress={onClose} style={{ marginTop: space.sm }} />
    </Sheet>
  );
}

function TimeSheet({ value, offerNow, onPick, onClose }: { value: string | null; offerNow: boolean; onPick: (t: string | null) => void; onClose: () => void }) {
  const [clock, setClock] = useState(value);
  // Before an hour is picked there is nothing to show as morning or evening but the time of day it is now.
  const [pm, setPm] = useState(() => Number((value ?? clockAt()).slice(0, 2)) >= 12);
  const hour = clock ? Number(clock.slice(0, 2)) : null;
  const minute = clock ? Number(clock.slice(3)) : 0;
  const hour12 = hour === null ? null : hour % 12 || 12;
  const at = (h12: number, half: boolean) => (h12 % 12) + (half ? 12 : 0);
  const setHalf = (half: boolean) => {
    setPm(half);
    if (hour12 !== null) setClock(makeClock(at(hour12, half), minute));
  };
  const addMinutes = (n: number) => {
    if (hour === null) return;
    const total = (hour * 60 + minute + n + 1440) % 1440;
    setClock(makeClock(Math.floor(total / 60), total % 60));
    setPm(total >= 720);
  };
  return (
    <Sheet label="time" onClose={onClose}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <T variant="h1" muted={!clock} style={{ flexShrink: 1, ...font.money }} accessibilityLiveRegion="polite" numberOfLines={1}>
          {clock ? formatClock(clock) : 'No time'}
        </T>
        <View style={{ flexDirection: 'row', marginRight: -space.sm }}>
          <Chip label="am" accessibilityLabel="Morning, am" active={!pm} onPress={() => setHalf(false)} style={{ marginBottom: 0 }} />
          <Chip label="pm" accessibilityLabel="Afternoon or evening, pm" active={pm} onPress={() => setHalf(true)} style={{ marginBottom: 0 }} />
        </View>
      </View>

      <T variant="small" muted style={{ marginTop: space.md }}>
        Hour
      </T>
      {chunks(Array.from({ length: 12 }, (_, i) => i + 1), 6).map((row) => (
        <View key={row[0]} style={{ flexDirection: 'row' }}>
          {row.map((h) => (
            <Cell key={h} text={String(h)} label={`${h} ${pm ? 'pm' : 'am'}`} selected={h === hour12} onPress={() => setClock(makeClock(at(h, pm), minute))} />
          ))}
        </View>
      ))}

      {hour !== null ? (
        <>
          <T variant="small" muted style={{ marginTop: space.sm }}>
            Minutes
          </T>
          {chunks(Array.from({ length: 12 }, (_, i) => i * 5), 6).map((row) => (
            <View key={row[0]} style={{ flexDirection: 'row' }}>
              {row.map((m) => (
                <Cell key={m} text={String(m).padStart(2, '0')} label={`${m} minutes`} selected={m === minute} onPress={() => setClock(makeClock(hour, m))} />
              ))}
            </View>
          ))}
        </>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: space.md }}>
        {offerNow ? (
          <Chip
            label="Now"
            onPress={() => {
              const now = clockAt();
              setClock(now);
              setPm(now >= '12:00');
            }}
          />
        ) : null}
        {hour !== null ? (
          <>
            <Chip label="−1 min" accessibilityLabel="One minute earlier" onPress={() => addMinutes(-1)} />
            <Chip label="+1 min" accessibilityLabel="One minute later" onPress={() => addMinutes(1)} />
          </>
        ) : null}
        {value ? <Chip label="Remove time" onPress={() => onPick(null)} /> : null}
      </View>
      <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.xs }}>
        <Button title="Cancel" variant="secondary" onPress={onClose} style={{ flex: 1 }} />
        <Button title="Done" onPress={() => onPick(clock)} disabled={!clock} style={{ flex: 1 }} />
      </View>
    </Sheet>
  );
}
