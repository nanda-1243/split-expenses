/**
 * Stacked monthly bars: one column per month, one colour per category series
 * (largest series at the bottom, same order every month). Each column is ONE
 * button whose a11y label reads every segment ("Nov 2026, ₹12,400: Food
 * ₹5,100, Travel ₹4,000, …"), so screen readers get the whole stack without
 * relying on colour and without nested interactive elements. A legend with
 * names is always rendered. Plain Views, not SVG, so web needs no special
 * event/a11y props.
 */
import { Pressable, StyleSheet, View } from 'react-native';
import { OTHER_KEY, type StackedData } from '../../features/reports/stacked';
import { T } from '../components';
import { font, space, useTheme } from '../theme';

export function StackedBars({
  data,
  labelFor,
  longLabelFor,
  selectedYm,
  onPressMonth,
  formatValue,
  height = 140,
}: {
  data: StackedData;
  labelFor: (ym: string) => string;
  longLabelFor: (ym: string) => string;
  selectedYm?: string | null;
  onPressMonth?: (ym: string) => void;
  formatValue: (v: number) => string;
  height?: number;
}) {
  const t = useTheme();
  const max = Math.max(1, data.max);
  // Series come biggest first; "Other" is always the look's quietest colour.
  const colorAt = (i: number) => (data.series[i].key === OTHER_KEY ? t.chart[t.chart.length - 1] : t.chart[Math.min(i, t.chart.length - 1)]);
  return (
    <View>
      <View style={{ height, flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
        {data.columns.map((c) => {
          const selected = c.ym === selectedYm;
          const parts = data.series
            .map((s, i) => ({ s, v: c.values[i] }))
            .filter((p) => p.v > 0)
            .map((p) => `${p.s.name} ${formatValue(p.v)}`);
          const a11y = `${longLabelFor(c.ym)}, ${formatValue(c.total)}${parts.length ? `: ${parts.join(', ')}` : ', nothing spent'}`;
          const colH = (c.total / max) * (height - 18);
          return (
            <Pressable
              key={c.ym}
              onPress={onPressMonth ? () => onPressMonth(c.ym) : undefined}
              disabled={!onPressMonth}
              accessibilityRole={onPressMonth ? 'button' : undefined}
              accessibilityLabel={onPressMonth ? `${a11y}. Show this month` : a11y}
              accessibilityState={{ selected }}
              style={({ pressed }) => ({ flex: 1, height: '100%', justifyContent: 'flex-end', opacity: pressed ? 0.7 : 1 })}
            >
              {c.total > 0 ? (
                <T variant="caption" muted numberOfLines={1} style={{ textAlign: 'center', fontSize: 9, marginBottom: 2, ...font.money }}>
                  {compact(formatValue(c.total))}
                </T>
              ) : null}
              <View
                style={{
                  height: Math.max(c.total > 0 ? 3 : 0, colH),
                  borderTopLeftRadius: t.radius.sm / 2,
                  borderTopRightRadius: t.radius.sm / 2,
                  overflow: 'hidden',
                  flexDirection: 'column-reverse',
                  borderWidth: selected ? 2 : 0,
                  borderBottomWidth: 0,
                  borderColor: t.text,
                }}
              >
                {data.series.map((s, i) =>
                  c.values[i] > 0 ? (
                    <View
                      key={s.key}
                      style={{
                        flexGrow: c.values[i],
                        flexBasis: 0,
                        backgroundColor: colorAt(i),
                        // 1px surface gap between segments keeps adjacent colours distinct.
                        borderTopWidth: StyleSheet.hairlineWidth * 2,
                        borderTopColor: t.card,
                      }}
                    />
                  ) : null,
                )}
              </View>
            </Pressable>
          );
        })}
      </View>
      <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.textMuted, opacity: 0.6 }} />
      <View style={{ flexDirection: 'row', gap: space.sm, marginTop: 4 }}>
        {data.columns.map((c) => (
          <T key={c.ym} variant="caption" muted={c.ym !== selectedYm} numberOfLines={1} style={{ flex: 1, textAlign: 'center', fontSize: 10, fontWeight: c.ym === selectedYm ? '700' : '400' }}>
            {labelFor(c.ym)}
          </T>
        ))}
      </View>
      {data.series.length > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.md }}>
          {data.series.map((s, i) => (
            <View key={s.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: colorAt(i) }} />
              <T variant="small" muted>
                {s.name}
              </T>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** "₹12,400" → "₹12.4k" so six columns of labels fit on a phone. */
function compact(s: string): string {
  const m = /^([^\d-]*)(-?[\d,]+)(?:\.\d+)?(.*)$/.exec(s);
  if (!m) return s;
  const n = Number(m[2].replace(/,/g, ''));
  if (Math.abs(n) < 1000) return `${m[1]}${n}${m[3]}`;
  if (Math.abs(n) < 100_000) return `${m[1]}${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, '')}k${m[3]}`;
  if (Math.abs(n) < 10_000_000) return `${m[1]}${(n / 100_000).toFixed(1).replace(/\.0$/, '')}L${m[3]}`;
  return `${m[1]}${(n / 10_000_000).toFixed(1).replace(/\.0$/, '')}Cr${m[3]}`;
}
