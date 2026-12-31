/** Dark grey, a fine grid, and one copper line that climbs. */
import { circle, path, stroke } from '../node';
import { quietHeading } from './calm';
import { WHITE_CARD, type Scene } from './scene';

const COPPER = '#D39A6C';

export const graphite: Scene = {
  id: 'graphite',
  name: 'Graphite',
  sky: [[0, '#1C1E21'], [1, '#25282C']],
  land: [[0, '#25282C'], [1, '#181A1C']],
  top: [
    stroke([124, 142, 160, 178, 196].map((y) => `M0 ${y} H360`).join(' '), '#33373C', 0.8), stroke([30, 90, 150, 210, 270, 330].map((x) => `M${x} 124 V214`).join(' '), '#33373C', 0.8),
    path('M0 190 L60 180 L120 184 L180 164 L240 168 L300 144 L330 138 V214 H0Z', COPPER, { fillOpacity: 0.08 }),
    stroke('M-4 191 L60 180 L120 184 L180 164 L240 168 L300 144 L330 138', COPPER, 1.8), circle(330, 138, 7, COPPER, { fillOpacity: 0.25 }), circle(330, 138, 3.2, COPPER),
  ],
  foot: [stroke('M22 48 H338', '#3A3E44', 0.8), stroke('M22 48 H64', COPPER, 1.8)],
  look: { ...WHITE_CARD, title: '#F4F3F0', footText: '#C3C5C8', card: '#2B2F34', text: '#F4F3F0', muted: '#B9BCC1', rule: '#42474E', owed: '#8FD4AA', owe: '#F2A594' },
  heading: quietHeading({ ink: '#F4F3F0', soft: COPPER, lift: 10, y: 34 }),
};
