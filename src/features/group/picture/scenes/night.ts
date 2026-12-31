/** Dunes at night, a moon, and one window with a light on. */
import { at, circle, path, rect } from '../node';
import { WHITE_CARD, type Scene } from './scene';

export const night: Scene = {
  id: 'night',
  name: 'Quiet night',
  sky: [[0, '#141B27'], [1, '#2B3A50']],
  land: [[0, '#1A2432'], [1, '#111822']],
  top: [
    circle(286, 128, 14, '#EDE7D6'),
    ...[[44, 126, 1], [118, 112, 0.8], [186, 134, 0.9], [232, 108, 0.7], [334, 112, 0.8]].map(([x, y, r]) => circle(x, y, r, '#FFFFFF', { fillOpacity: 0.6 })),
    path('M0 178 C70 150 130 152 190 172 C240 188 300 176 360 158 V214 H0Z', '#2A3A51'),
    path('M0 192 C60 186 120 176 180 184 C250 193 310 192 360 184 V214 H0Z', '#1A2432'),
  ],
  foot: [
    path('M0 74 C80 48 150 52 220 66 C280 78 320 70 360 60 V104 H0Z', '#223043'),
    at(104, 57, [circle(0, -4, 22, '#F4C36A', { fillOpacity: 0.07 }), rect(-11, -10, 22, 16, '#34455C'), path('M-14 -10 L0 -21 L14 -10Z', '#42556F'), rect(-3, -6, 6, 6, '#F4C36A')]),
    path('M0 90 C90 78 180 92 260 88 C300 86 330 82 360 84 V104 H0Z', '#182230'),
  ],
  look: { ...WHITE_CARD, footText: '#C6CFDB', card: '#1F2A39', text: '#F1F3F6', muted: '#B0BAC8', rule: '#35435A', owed: '#86D3A5', owe: '#F2A594' },
};
