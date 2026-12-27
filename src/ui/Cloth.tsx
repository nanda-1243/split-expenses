import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';

/** White running stitches along the edge of the red cloth (Bahi look). Fills its parent; purely decorative. */
export function Stitches({ rings = 2, inset = 8, gap = 8, color = '#FFFFFF', radius = 14 }: { rings?: number; inset?: number; gap?: number; color?: string; radius?: number }) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  return (
    <View
      style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (Math.abs(width - box.w) > 0.5 || Math.abs(height - box.h) > 0.5) setBox({ w: width, h: height });
      }}
    >
      {box.w > 0 && (
        <Svg width={box.w} height={box.h}>
          {Array.from({ length: rings }, (_, i) => {
            const p = inset + i * gap;
            const [w, h] = [box.w - 2 * p, box.h - 2 * p];
            return w > 0 && h > 0 ? (
              <Rect key={i} x={p} y={p} width={w} height={h} rx={Math.max(2, radius - i * 3)} fill="none" stroke={color} strokeOpacity={0.8} strokeWidth={1.5} strokeDasharray="7 4.5" strokeLinecap="round" />
            ) : null;
          })}
        </Svg>
      )}
    </View>
  );
}
