/**
 * Part-to-whole donut (≤ 7 segments: fold the tail into "Other" with
 * foldSegments). Colour follows the entity (the category's own colour), never
 * its rank. Segments are separated by a 2px surface-coloured gap. Tapping a
 * segment selects it: the centre shows its label, value and share. Identity is
 * never colour-alone: callers render a legend list with names and values.
 */
import { useState } from 'react';
import { Platform, View } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';
import { T } from '../components';
import { font, useTheme } from '../theme';

/**
 * react-native-svg on web forwards RN responder props to the DOM (React warns
 * "Unknown event handler property"). Use a plain DOM click there; native keeps onPress.
 */
function pressProps(fn: () => void): object {
  return Platform.OS === 'web' ? { onClick: fn } : { onPress: fn };
}

/** Same story for a11y: the DOM wants aria-label/role, native wants accessible + accessibilityLabel. */
function a11yProps(label: string): object {
  return Platform.OS === 'web' ? { 'aria-label': label, role: 'img' } : { accessible: true, accessibilityLabel: label };
}

export interface DonutSegment {
  key: string;
  label: string;
  value: number;
  color: string;
}

const OTHER_COLOR = '#94A3B8';

/** Keep the `max` largest segments and fold the rest into one "Other" slice. */
export function foldSegments(segments: DonutSegment[], max = 6, otherKey = '__other'): DonutSegment[] {
  const sorted = [...segments].filter((s) => s.value > 0).sort((a, b) => b.value - a.value);
  if (sorted.length <= max + 1) return sorted;
  const head = sorted.slice(0, max);
  const rest = sorted.slice(max).reduce((a, s) => a + s.value, 0);
  return [...head, { key: otherKey, label: `Other (${sorted.length - max})`, value: rest, color: OTHER_COLOR }];
}

function arcPath(cx: number, cy: number, rOuter: number, rInner: number, a0: number, a1: number): string {
  const p = (r: number, a: number) => `${(cx + r * Math.sin(a)).toFixed(3)} ${(cy - r * Math.cos(a)).toFixed(3)}`;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return [
    `M ${p(rOuter, a0)}`,
    `A ${rOuter} ${rOuter} 0 ${large} 1 ${p(rOuter, a1)}`,
    `L ${p(rInner, a1)}`,
    `A ${rInner} ${rInner} 0 ${large} 0 ${p(rInner, a0)}`,
    'Z',
  ].join(' ');
}

export function Donut({
  segments,
  size = 176,
  thickness = 24,
  centerTitle,
  centerValue,
  formatValue,
  onPressSegment,
}: {
  segments: DonutSegment[];
  size?: number;
  thickness?: number;
  centerTitle: string;
  centerValue: string;
  formatValue: (v: number) => string;
  onPressSegment?: (key: string | null) => void;
}) {
  const t = useTheme();
  const [selected, setSelected] = useState<string | null>(null);
  const total = segments.reduce((a, s) => a + Math.max(0, s.value), 0);
  const r = size / 2;
  const rInner = r - thickness;
  const sel = segments.find((s) => s.key === selected) ?? null;

  const toggle = (key: string) => {
    const next = selected === key ? null : key;
    setSelected(next);
    onPressSegment?.(next);
  };

  const live = segments.filter((s) => s.value > 0);
  // Cumulative start/end angles (radians, clockwise from 12 o'clock).
  const arcs = live.reduce<{ seg: DonutSegment; a0: number; a1: number }[]>((acc, seg) => {
    const a0 = acc.length ? acc[acc.length - 1].a1 : 0;
    acc.push({ seg, a0, a1: a0 + (seg.value / total) * Math.PI * 2 });
    return acc;
  }, []);
  return (
    <View
      style={{ width: size, height: size, alignSelf: 'center' }}
      accessible={false}
      accessibilityLabel={`${centerTitle} ${centerValue}`}
    >
      <Svg width={size} height={size}>
        {total <= 0 ? (
          <Circle cx={r} cy={r} r={r - thickness / 2} stroke={t.chip} strokeWidth={thickness} fill="none" />
        ) : live.length === 1 ? (
          <Circle
            cx={r}
            cy={r}
            r={r - thickness / 2}
            stroke={live[0].color}
            strokeWidth={thickness}
            fill="none"
            {...pressProps(() => toggle(live[0].key))}
            {...a11yProps(`${live[0].label}: ${formatValue(live[0].value)}, 100%`)}
          />
        ) : (
          <G>
            {arcs.map(({ seg: s, a0, a1 }) => {
              const dim = sel && sel.key !== s.key;
              return (
                <Path
                  key={s.key}
                  d={arcPath(r, r, r - 1, rInner, a0, a1)}
                  fill={s.color}
                  opacity={dim ? 0.3 : 1}
                  stroke={t.card}
                  strokeWidth={2}
                  {...pressProps(() => toggle(s.key))}
                  {...a11yProps(`${s.label}: ${formatValue(s.value)}, ${Math.round((s.value / total) * 100)}%`)}
                />
              );
            })}
          </G>
        )}
      </Svg>
      <View pointerEvents="none" style={{ position: 'absolute', top: thickness, left: thickness, right: thickness, bottom: thickness, alignItems: 'center', justifyContent: 'center' }}>
        <T variant="small" muted numberOfLines={1}>
          {sel ? sel.label : centerTitle}
        </T>
        <T variant="h3" style={font.money} numberOfLines={1}>
          {sel ? formatValue(sel.value) : centerValue}
        </T>
        {sel && total > 0 ? (
          <T variant="small" muted>
            {Math.round((sel.value / total) * 100)}%
          </T>
        ) : null}
      </View>
    </View>
  );
}
