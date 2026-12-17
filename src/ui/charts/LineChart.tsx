/**
 * Month-over-month trend: one 2px line with ≥8px markers, plus a dashed
 * reference line for the average (dashing marks it as a reference, not data).
 * The latest point is direct-labelled; tap any month to read its value.
 * Gridlines are solid hairlines. Each month column is an a11y-labelled
 * hit target, wider than the mark.
 */
import { useState } from 'react';
import { Pressable, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import { T } from '../components';
import { font, useTheme } from '../theme';

export interface LinePoint {
  key: string;
  label: string; // "Dec"
  longLabel: string; // "December 2026"
  value: number;
}

export function LineChart({
  points,
  average,
  formatValue,
  height = 140,
  selectedKey,
}: {
  points: LinePoint[];
  average?: number | null;
  formatValue: (v: number) => string;
  height?: number;
  /** Month to emphasise (e.g. the month being viewed). */
  selectedKey?: string;
}) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const [tapped, setTapped] = useState<string | null>(null);
  const padTop = 12;
  const padBottom = 6;
  const padX = 16; // matches the centre of the 32px month labels below
  const max = Math.max(1, ...points.map((p) => p.value), average ?? 0) * 1.1;
  const plotH = height - padTop - padBottom;
  const step = points.length > 1 ? (width - padX * 2) / (points.length - 1) : 0;
  const x = (i: number) => (points.length > 1 ? padX + i * step : width / 2);
  const y = (v: number) => padTop + plotH - (v / max) * plotH;
  const focus = points.find((p) => p.key === tapped) ?? points.find((p) => p.key === selectedKey) ?? points[points.length - 1];

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);

  return (
    <View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
        <T variant="small" muted style={font.money}>
          {focus ? `${focus.longLabel}: ${formatValue(focus.value)}` : ''}
        </T>
        {average !== null && average !== undefined ? (
          <T variant="small" muted style={font.money}>
            - - avg {formatValue(average)}
          </T>
        ) : null}
      </View>
      <View onLayout={onLayout} style={{ height }}>
        {width > 0 && (
          <Svg width={width} height={height}>
            {[0.5, 1].map((f) => (
              <Line key={f} x1={0} x2={width} y1={padTop + plotH * (1 - f)} y2={padTop + plotH * (1 - f)} stroke={t.border} strokeWidth={1} />
            ))}
            <Line x1={0} x2={width} y1={padTop + plotH} y2={padTop + plotH} stroke={t.textMuted} strokeOpacity={0.6} strokeWidth={1} />
            {average !== null && average !== undefined && average > 0 ? (
              <Line x1={0} x2={width} y1={y(average)} y2={y(average)} stroke={t.textMuted} strokeWidth={1.5} strokeDasharray="5 4" />
            ) : null}
            <Polyline
              points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')}
              fill="none"
              stroke={t.primary}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {points.map((p, i) => (
              <Circle key={p.key} cx={x(i)} cy={y(p.value)} r={p.key === focus?.key ? 5 : 4} fill={p.key === focus?.key ? t.primary : t.card} stroke={t.primary} strokeWidth={2} />
            ))}
          </Svg>
        )}
        {/* Hit targets + a11y: one column per month, wider than the marker. */}
        <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, flexDirection: 'row' }}>
          {points.map((p) => (
            <Pressable
              key={p.key}
              style={{ flex: 1 }}
              accessibilityRole="button"
              accessibilityLabel={`${p.longLabel}: ${formatValue(p.value)}`}
              onPress={() => setTapped(tapped === p.key ? null : p.key)}
            />
          ))}
        </View>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4, paddingHorizontal: 0 }}>
        {points.map((p) => (
          <T key={p.key} variant="caption" muted style={{ fontSize: 10, width: 32, textAlign: 'center', fontWeight: p.key === focus?.key ? '700' : '400' }}>
            {p.label}
          </T>
        ))}
      </View>
    </View>
  );
}
