/** Illustrated group covers (Faces look): mountains for a trip, a lit building for home, a set table for the rest. */
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import type { GroupType } from '../db/schema';

const H = 210;

/** Runs up under the status bar, so it draws its own top inset. */
export function GroupCover({ type, children }: { type: GroupType; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const [w, setW] = useState(390);
  const h = H + insets.top;
  const x = Math.max(0, w - 390); // drawings are 390 wide and hug the right edge
  const scene = type === 'trip' ? 'trip' : type === 'home' || type === 'couple' ? 'home' : 'table';
  const sky = { trip: ['#2456B4', '#6FA9DC'], home: ['#2A2358', '#A3527A'], table: ['#7A2E1D', '#B4552B'] }[scene];
  return (
    <View style={{ height: h, marginTop: -insets.top }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      <View style={{ position: 'absolute' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Svg width={w} height={h}>
        <Defs>
          <LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={sky[0]} />
            <Stop offset="1" stopColor={sky[1]} />
          </LinearGradient>
        </Defs>
        <Rect width={w} height={h} fill="url(#sky)" />
        <G transform={`translate(${x} ${h - 222})`}>{scene === 'trip' ? <Mountains left={-x} /> : scene === 'home' ? <Building left={-x} /> : <Table left={-x} />}</G>
        </Svg>
      </View>
      <View style={{ paddingTop: insets.top }}>{children}</View>
    </View>
  );
}

function Mountains({ left }: { left: number }) {
  return (
    <>
      <G transform="translate(48 20)">
        <Path d={`M${left - 48} 178 L60 152 L110 166 L176 128 L214 146 L300 56 L336 96 L358 80 L400 122 V240 H${left - 48}Z`} fill="#6E9BD2" />
      <Path d="M300 56 L336 96 L324 100 L311 91 L298 107 L284 95 L268 102 L262 96Z M358 80 L385 107 L372 105 L360 114 L346 91Z" fill="#FFFFFF" />
      </G>
      <G transform="translate(20 8)">
        <Path d={`M${left - 20} 202 L84 164 L130 178 L236 116 L300 158 L350 134 L400 164 V240 H${left}Z`} fill="#3B69A8" />
      <Path d="M236 116 L300 158 L284 162 L262 150 L246 161 L230 145 L212 153 L194 140Z" fill="#EAF4FB" />
      <Path d="M236 116 L300 158 L284 162 L262 150 L246 161 L242 135Z" fill="#C4DCF0" />
      </G>
      <Path d={`M${left} 208 C60 184 120 192 180 200 S310 184 400 196 V240 H${left}Z`} fill="#1F5A4C" />
      {[240, 262, 350, 374].map((x, i) => (
        <Path key={x} d={`M${x} ${172 + (i % 3) * 7} l11 26 h-6 l9 18 h-28 l9 -18 h-6Z`} fill={i % 2 ? '#174639' : '#1B5044'} />
      ))}
      <Path d="M286 216 L302 186 L328 216Z" fill="#F3A712" />
      <Path d="M302 186 L328 216 H312Z" fill="#C97F06" />
      <Path d="M302 198 L308 216 H296Z" fill="#5A3000" />
    </>
  );
}

function Building({ left }: { left: number }) {
  const lit = new Set([1, 3, 4, 8, 10, 14, 17]);
  return (
    <>
      <Circle cx={196} cy={60} r={13} fill="#FBE3B5" />
      <Path d={`M${left} 178 H60 V150 H112 V168 H168 V134 H214 V240 H${left}Z`} fill="#4A2F66" />
      <Rect x={226} y={48} width={132} height={180} fill="#1D1840" />
      <Rect x={226} y={48} width={34} height={180} fill="#2A2358" />
      <Rect x={218} y={42} width={148} height={8} rx={2} fill="#120E2B" />
      {Array.from({ length: 18 }, (_, i) => (
        <Rect key={i} x={240 + (i % 3) * 38} y={64 + Math.floor(i / 3) * 25} width={24} height={15} rx={1.5} fill={lit.has(i) ? '#FFC861' : '#3D3570'} />
      ))}
      <Rect x={318} y={26} width={26} height={18} rx={3} fill="#120E2B" />
      <Path d={`M${left} 212 H400 V240 H${left}Z`} fill="#120E2B" />
    </>
  );
}

function Table({ left }: { left: number }) {
  const bulbs = [40, 96, 152, 208, 264, 320, 372];
  return (
    <>
      <Path d={`M${left} 8 Q150 52 400 4`} stroke="#4A1A0E" strokeWidth={2} fill="none" />
      {bulbs.slice(3).map((x, i) => (
        <Circle key={x} cx={x} cy={[37, 33, 24, 14][i]} r={6} fill="#FFD98A" />
      ))}
      <Path d={`M${left} 176 H400 V240 H${left}Z`} fill="#4A1A0E" />
      <Path d={`M${left} 170 H400 V182 H${left}Z`} fill="#6B2917" />
      {/* biryani handi, a stack of plates, two chai glasses */}
      <Path d="M238 122 H326 C334 150 320 170 304 170 H260 C244 170 230 150 238 122Z" fill="#D98A2B" />
      <Path d="M290 122 H326 C334 150 320 170 304 170 H290Z" fill="#B66C18" />
      <Path d="M232 114 H332 V123 H232Z" fill="#F3B451" />
      <Path d="M262 114 C264 98 300 98 302 114Z" fill="#F3B451" />
      <Circle cx={282} cy={98} r={5} fill="#D98A2B" />
      <Path d="M340 146 H362 L358 170 H344Z" fill="#C7753A" />
      <Path d="M340 146 H362 L361 152 H341Z" fill="#F2DDC4" />
      <Path d="M368 146 H390 L386 170 H372Z" fill="#C7753A" />
      <Path d="M368 146 H390 L389 152 H369Z" fill="#F2DDC4" />
    </>
  );
}
