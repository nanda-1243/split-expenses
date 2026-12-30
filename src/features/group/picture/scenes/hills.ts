/** Snowy hills at sunrise, a tent, and a car on the road at the foot. */
import { circle, path } from '../node';
import { bird, car, cloud, pines, road, tent } from './parts';
import { FOOT, WHITE_CARD, type Scene } from './scene';

export const hills: Scene = {
  id: 'hills',
  name: 'Hills at sunrise',
  sky: [[0, '#1B3B86'], [0.42, '#3E70C2'], [0.74, '#F0A27C'], [1, '#FFD690']],
  land: [[0, '#1F5A4C'], [1, '#123B33']],
  top: [
    circle(238, 126, 54, '#FFE7B0', { fillOpacity: 0.14 }),
    circle(238, 126, 37, '#FFE7B0', { fillOpacity: 0.22 }),
    circle(238, 126, 21, '#FFF3D0'),
    cloud(20, 108, 0.75, '#FFFFFF', 0.5),
    cloud(146, 104, 0.55, '#FFFFFF', 0.4),
    bird(190, 118, 0.85, '#1B3B86'),
    bird(203, 109, 0.62, '#1B3B86'),
    bird(178, 109, 0.55, '#1B3B86'),
    path('M0 158 L34 134 L62 147 L104 116 L142 149 L178 137 L214 157 L262 118 L306 78 L338 105 L360 93 V204 H0Z', '#7A78B4'),
    path('M306 78 L338 105 L329 107 L318 100 L309 110 L298 99 L286 104 L281 101Z', '#FFF3EA'),
    path('M306 78 L338 105 L329 107 L318 100 L311 108Z', '#E9C9CF'),
    path('M104 116 L120 130 L113 132 L105 127 L97 134 L88 128Z', '#FFF3EA'),
    path('M0 178 L48 152 L92 172 L150 144 L196 170 L238 152 L290 174 L330 146 L360 162 V210 H0Z', '#4A5C9B'),
    path('M150 144 L196 170 L238 152 L290 174 L330 146 L360 162 V210 H168 L160 168Z', '#42538F'),
    path('M0 188 C50 166 110 174 170 184 S300 166 360 174 V234 H0Z', '#2C7A66'),
    ...pines([[8, 192, 0.62], [24, 188, 0.82], [44, 186, 0.66], [66, 185, 0.5], [282, 183, 0.55], [340, 185, 0.86], [356, 187, 0.7]], ['#1D5C4E', '#174B40'], ['#23695A', '#1B5549']),
    tent(306, 192, 0.92, '#F3A712', '#C97F06', '#5A3000'),
    path('M0 198 C60 186 120 194 190 196 S320 188 360 192 V234 H0Z', '#1F5A4C'),
  ],
  foot: [
    path(`M0 26 C70 14 130 32 200 22 S320 14 360 22 V${FOOT} H0Z`, '#17493D'),
    ...pines([[20, 50, 0.9], [44, 48, 0.66], [324, 44, 0.95], [348, 48, 0.76], [300, 46, 0.55]], ['#2A7563', '#1E5B4D'], ['#24695A', '#1A5044']),
    ...road('#123B33'),
    car(236, FOOT - 21, 0.95),
  ],
  look: WHITE_CARD,
};
