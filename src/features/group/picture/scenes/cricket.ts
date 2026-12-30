/** A match under the floodlights. */
import { at, circle, path, rect, stroke, type PicNode } from '../node';
import { shadow, spots } from './props';
import { FOOT, WHITE_CARD, type Scene } from './scene';

const CROWD = ['#F2C230', '#FFFFFF', '#E4502F', '#7FC6E8', '#FF9EC4', '#F28A2E'];
const tower = (x: number, y: number, s: number): PicNode =>
  at(x, y, [
    circle(0, -72, 40, '#EAF7FF', { fillOpacity: 0.07 }), circle(0, -72, 26, '#EAF7FF', { fillOpacity: 0.12 }),
    stroke('M-4 0 L-2 -62 M4 0 L2 -62 M-3.6 -12 L3 -26 M3.6 -12 L-3 -26 M-3 -34 L2.6 -46 M3 -34 L-2.6 -46', '#0A2036', 1.6), path('M-17 -82 H17 L15 -61 H-15Z', '#0A2036'),
    spots(Array.from({ length: 12 }, (_, i) => [-10.8 + (i % 4) * 7.2, -77.6 + Math.floor(i / 4) * 6]), 2.3, '#F4FBFF'),
  ], s);
/** A fielder 30 high; `limbs` are his legs, then his arms. */
const player = (x: number, y: number, s: number, kit: string, cap: string, legs: string, arms: string, more: PicNode[] = []): PicNode =>
  at(x, y, [shadow(0, 0.6, 10, 1.8), stroke(legs, kit, 3.4), path('M-4 -20 H4 L3.6 -9 H-3.6Z', kit), stroke(arms, kit, 2.6), circle(0, -24, 3.6, '#8A5A3C'), path('M-4 -24 C-4 -29.6 4 -29.6 4 -24 H6.6 V-22.8 H-4Z', cap), ...more], s);
const wicket = (x: number, y: number, s: number): PicNode => at(x, y, [stroke('M-3 0 V-12 M0 0 V-12 M3 0 V-12', '#F6E3B4', 1.3), stroke('M-3.6 -12.6 H3.6', '#F6E3B4', 1)], s);

export const cricket: Scene = {
  id: 'cricket',
  name: 'Evening cricket',
  sky: [[0, '#0A1C3B'], [0.5, '#15496B'], [0.72, '#3C9396'], [1, '#8ECBB0']],
  land: [[0, '#2A8047'], [1, '#14512E']],
  top: [
    tower(36, 166, 0.78), tower(324, 166, 0.86), tower(118, 160, 0.42), tower(246, 160, 0.42),
    // stands
    path('M0 166 V140 C60 128 120 136 180 136 C240 136 300 128 360 140 V166Z', '#0F3350'), path('M0 141 C60 129 120 137 180 137 C240 137 300 129 360 141 V136 C300 124 240 131 180 131 C120 131 60 124 0 136Z', '#0A2036'),
    ...CROWD.map((c, k) => spots(Array.from({ length: 96 }, (_, i) => i).filter((i) => (i * 5 + Math.floor(i / 7)) % 6 === k).map((i) => [5 + (i % 32) * 11.3 + ((i * 7) % 5), 145.6 + Math.floor(i / 32) * 5.6 + ((i * 3) % 3) * 0.7]), 1.7, c, { fillOpacity: 0.85 })),
    rect(0, 162, 360, 5, '#FFFFFF'), ...Array.from({ length: 9 }, (_, i) => rect(i * 41, 162, 24, 5, ['#E4502F', '#2F55D4', '#F2C230'][i % 3])),
    // the ground
    rect(0, 167, 360, 50, '#2F8F4E'), ...[0, 2, 4, 6].map((i) => path(`M${i * 52 - 6} 167 H${i * 52 + 40} L${i * 60 + 24} 217 H${i * 60 - 34}Z`, '#38A059')),
    path('M0 172 C100 168 260 168 360 172', 'none', { stroke: '#F6F4EA', strokeWidth: 1.4 }),
    path('M92 182 H272 L290 198 H74Z', '#D9BC82'), stroke('M112 182.6 L98 197 M252 182.6 L266 197', '#F6F4EA', 1),
    wicket(100, 193, 1.1), wicket(262, 193, 1.1),
    // bowler, batter, keeper, two in the field
    player(124, 194, 1.06, '#2F55D4', '#F2C230', 'M-1 -10 L-9 -3 L-12 -6 M1 -10 L7 -5 L8 0', 'M-3 -18 L-9 -14 M3 -18 L6 -29', [circle(6.6, -31, 1.8, '#D9362B')]),
    player(246, 195, 1.1, '#F28A2E', '#17324E', 'M-2 -10 L-6 0 M2 -10 L6 0', 'M3 -18 L-6 -16 M-3 -18 L-7 -15', [path('M-8.6 -19 L-6.6 -18 L-13.4 -1 L-17 -2.6Z', '#E8C07A')]),
    player(286, 192, 0.9, '#2F55D4', '#F2C230', 'M-2 -10 L-7 -5 L-4 0 M2 -10 L7 -5 L5 0', 'M-3 -17 L-9 -12 M3 -17 L-7 -11'),
    player(44, 184, 0.7, '#2F55D4', '#F2C230', 'M-1 -9 L-3 0 M1 -9 L3 0', 'M-3 -18 L-7 -11 M3 -18 L7 -11'), player(178, 178, 0.56, '#2F55D4', '#F2C230', 'M-1 -9 L-3 0 M1 -9 L3 0', 'M-3 -18 L-7 -11 M3 -18 L7 -11'), player(326, 180, 0.62, '#2F55D4', '#F2C230', 'M-1 -9 L-3 0 M1 -9 L3 0', 'M-3 -18 L-7 -23 M3 -18 L7 -23'),
  ],
  foot: [
    ...[0, 2, 4].map((i) => path(`M${i * 72} 0 H${i * 72 + 72} L${(i * 72 + 72 - 180) * 1.5 + 180} ${FOOT} H${(i * 72 - 180) * 1.5 + 180}Z`, '#2C7E4A', { fillOpacity: 0.45 })),
    stroke('M-4 47 C90 37 270 37 364 47', '#0E3F24', 5, { strokeOpacity: 0.4 }), stroke('M-4 44 C90 34 270 34 364 44', '#F6F4EA', 5), stroke(Array.from({ length: 30 }, (_, i) => { const x = i * 12.4 + 2; return `M${x} ${(44 - 7.5 * (1 - ((x - 180) / 184) ** 2) + 2).toFixed(1)} l4 -4`; }).join(' '), '#C9C6BA', 1.2),
    // stumps, bails and a bat leaning on them
    shadow(262, 96, 34, 4), ...[246, 262, 278].flatMap((x) => [path(`M${x - 3} 96 V46 Q${x} 43 ${x + 3} 46 V96Z`, '#F0D49A'), rect(x + 0.6, 45, 2.4, 51, '#D3AE68'), rect(x - 3, 58, 6, 2.4, '#C8412B')]), rect(245, 42, 17, 3.4, '#F0D49A', { rx: 1.6 }), rect(263, 42, 17, 3.4, '#D3AE68', { rx: 1.6 }),
    path('M296 97 L318 60 L329.6 66.6 L308 104 C303 105 297 102 296 97Z', '#E8C07A'), path('M325 64 L329.6 66.6 L308 104 L304.6 103.6Z', '#C99A50'), stroke('M324 62 L338 38', '#C8412B', 4.6), stroke('M326 56 L330 58.4 M329 51 L333 53.4 M332 46 L336 48.4', '#8E2415', 1.2),
    // ball
    shadow(188, 95, 15, 3), circle(188, 83, 12.4, '#D9362B'), path('M188 95.4 A12.4 12.4 0 0 0 196 73.6 C197 82 194 90 184 94.8Z', '#A92319'), stroke('M179 75 C185 80 188 88 186 95', '#FFF3E0', 1.6), stroke('M181.6 80.6 l3 -2.4 M184.4 85.6 l3.4 -1.8 M185.4 91 l3.4 -0.6', '#FFF3E0', 1),
    // helmet and gloves
    at(76, 96, [shadow(0, 0.5, 34, 4), path('M-24 -6 C-28 -40 24 -44 25 -12 L26 -6Z', '#1F4FA8'), path('M4 -37 C20 -34 25 -24 25 -12 L26 -6 H12Z', '#173C82'), path('M20 -14 L38 -9 L37 -5 H12Z', '#173C82'), stroke('M26 -6 L33 0 H14 M29 -3 H10 M20 -5 L18 0', '#D9DEE7', 1.8), circle(-4, -25, 3.6, '#F2C230'), path('M-24 -6 H12 L10 0 H-20Z', '#1C2B44')]),
    at(134, 98, [path('M-14 0 C-17 -10 -14 -18 -10 -18 C-8 -22 -4 -22 -3 -19 C-1 -23 4 -22 4 -18 C7 -20 11 -18 10 -13 L15 -16 C19 -16 19 -11 15 -8 L10 0Z', '#FFFFFF'), stroke('M-9 -17 L-8 -8 M-3 -18 L-2 -8 M4 -17 L4 -8', '#9DB2C9', 1.8), rect(-14, -4, 24, 5, '#E4502F', { rx: 1.6 })]),
  ],
  look: WHITE_CARD,
};
