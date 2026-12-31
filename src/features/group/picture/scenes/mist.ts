/** Hills in the mist and one boat on still water, in the colours of the Silent theme. */
import { at, circle, el, path, stroke } from '../node';
import { bird } from './parts';
import { WHITE_CARD, type Scene } from './scene';

export const mist: Scene = {
  id: 'mist',
  name: 'Misty morning',
  sky: [[0, '#DCE5E2'], [0.55, '#E9EAE5'], [1, '#F1E1D6']],
  land: [[0, '#8DA5A1'], [1, '#D8E2DF']],
  top: [
    circle(268, 136, 17, '#FFF9F2'),
    bird(196, 124, 0.7, '#8DA5A1'), bird(207, 118, 0.5, '#8DA5A1'),
    path('M0 172 C40 142 78 134 118 152 C150 166 176 160 208 150 C250 136 306 146 360 166 V214 H0Z', '#CAD6D2'),
    path('M0 178 C30 170 60 176 104 182 C160 188 204 160 252 160 C296 160 330 176 360 184 V214 H0Z', '#AEC1BC'),
    path('M0 184 C50 164 92 166 140 184 C200 204 290 196 360 190 V214 H0Z', '#8DA5A1'),
  ],
  foot: [
    stroke('M34 44 H96 M264 38 H332 M20 66 H52 M296 62 H346 M60 90 H128 M236 88 H300', '#AEC1BC', 1.4),
    at(178, 74, [
      el('ellipse', { cx: 0, cy: 5, rx: 34, ry: 2.6, fill: '#A8BCB7' }),
      path('M-30 -8 C-20 0 20 0 32 -10 C29 0 22 4 14 4 H-14 C-22 4 -28 0 -30 -8Z', '#3F5B59'),
      path('M-9 -2 C-10 -13 -7 -16 -3 -16 C1 -16 4 -13 3 -2Z', '#3F5B59'), circle(-3, -20, 3.4, '#3F5B59'), stroke('M0 -12 L12 -18 M15 -26 L9 6', '#3F5B59', 1.6),
    ]),
  ],
  look: { ...WHITE_CARD, title: '#2B3A38', footText: '#2B3A38', card: '#FCFDFC', rule: '#E2E9E6' },
};
