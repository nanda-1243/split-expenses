/**
 * Daily bars for one series (one colour). Today is emphasised; the other days
 * recede. Tap a bar to read its exact value in the readout line above the
 * plot. Each bar has an a11y label, so the chart is fully readable without
 * colour. Rounded data-ends, 2px gaps, solid hairline baseline.
 */
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { T } from '../components';
import { font, useTheme } from '../theme';

export interface BarDatum {
  key: string;
  /** Short axis label, e.g. "17". */
  label: string;
  /** Long label for the readout / screen readers, e.g. "17 Dec". */
  longLabel: string;
  value: number;
}

export function BarChart({
  data,
  highlightKey,
  height = 120,
  formatValue,
  tickEvery = 7,
  emptyAfterKey,
}: {
  data: BarDatum[];
  highlightKey?: string | null;
  height?: number;
  formatValue: (v: number) => string;
  tickEvery?: number;
  /** Bars after this key are in the future: drawn as nothing, not as zero. */
  emptyAfterKey?: string | null;
}) {
  const t = useTheme();
  const [selected, setSelected] = useState<string | null>(null);
  const max = Math.max(0, ...data.map((d) => d.value));
  const maxDatum = data.find((d) => d.value === max && max > 0);
  const focus = data.find((d) => d.key === selected) ?? null;
  const highlightIdx = highlightKey ? data.findIndex((d) => d.key === highlightKey) : -1;
  const futureIdx = emptyAfterKey ? data.findIndex((d) => d.key === emptyAfterKey) : -1;

  return (
    <View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
        <T variant="small" muted style={font.money}>
          {focus ? `${focus.longLabel}: ${formatValue(focus.value)}` : maxDatum ? `Peak ${maxDatum.longLabel}: ${formatValue(max)}` : 'No spending yet'}
        </T>
      </View>
      <View style={{ height, flexDirection: 'row', alignItems: 'flex-end', gap: 2 }}>
        {data.map((d, i) => {
          const future = futureIdx >= 0 && i > futureIdx;
          const h = max > 0 ? Math.max(d.value > 0 ? 3 : 0, (d.value / max) * height) : 0;
          const emphasised = d.key === highlightKey || d.key === selected;
          return (
            <Pressable
              key={d.key}
              onPress={() => setSelected(selected === d.key ? null : d.key)}
              accessibilityRole="button"
              accessibilityLabel={`${d.longLabel}: ${future ? 'upcoming' : formatValue(d.value)}${d.key === highlightKey ? ', today' : ''}`}
              style={{ flex: 1, height, justifyContent: 'flex-end' }}
              hitSlop={{ top: 8, bottom: 8 }}
            >
              {!future && h > 0 ? (
                <View
                  style={{
                    height: h,
                    backgroundColor: t.primary,
                    opacity: emphasised || (!highlightKey && !selected) ? 1 : 0.45,
                    borderTopLeftRadius: 4,
                    borderTopRightRadius: 4,
                  }}
                />
              ) : null}
            </Pressable>
          );
        })}
      </View>
      <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.textMuted, opacity: 0.6 }} />
      {/* Axis labels are absolutely positioned at each bar's centre: a 31-day month gives each
          column ~10px, far too narrow to hold "15" without clipping. Regular ticks that would
          collide with the highlighted day (today) are dropped so the two never overlap. */}
      <View style={{ height: 14, marginTop: 4 }}>
        {data.map((d, i) => {
          const hi = highlightIdx >= 0 && i === highlightIdx;
          const tick = i % tickEvery === 0 && (highlightIdx < 0 || Math.abs(i - highlightIdx) >= 3);
          if (!hi && !tick) return null;
          return (
            <T
              key={d.key}
              variant="caption"
              muted
              numberOfLines={1}
              style={{
                position: 'absolute',
                left: `${((i + 0.5) / data.length) * 100}%`,
                width: 28,
                marginLeft: -14,
                fontSize: 9,
                textAlign: 'center',
                fontWeight: hi ? '700' : '400',
              }}
            >
              {d.label}
            </T>
          );
        })}
      </View>
    </View>
  );
}
