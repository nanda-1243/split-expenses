/** Hills, a sun and a house in one stroke of the pen. */
import { stroke } from '../node';
import { WHITE_CARD, type Scene } from './scene';

const PEN = '#B8371A';

export const oneLine: Scene = {
  id: 'one-line',
  name: 'One line',
  sky: [[0, '#EFDDCF'], [1, '#EFDDCF']],
  land: [[0, '#EFDDCF'], [1, '#EFDDCF']],
  top: [
    stroke('M-4 178 H28 C44 178 54 164 66 148 C76 134 82 134 90 146 C96 155 100 158 106 150 L122 128 C128 120 134 120 140 128 L166 164 C172 173 178 178 190 178 H206 C224 178 238 168 238 150 C238 134 226 124 212 124 C198 124 187 134 187 148 C187 164 200 178 224 178 H270 V152 H264 L286 134 L308 152 H302 V178 H289 V163 H281 V178 H364', PEN, 1.8),
  ],
  foot: [
    stroke('M-4 78 C10 78 14 70 26 70 C38 70 42 78 54 78 C66 78 70 70 82 70 C94 70 98 78 110 78 H208 C216 76 222 70 224 62 H180 V32 C194 36 204 46 208 57 H180 V62 H130 C132 70 138 76 146 78 H250 C262 78 266 70 278 70 C290 70 294 78 306 78 C318 78 322 70 334 70 C346 70 350 78 364 78', PEN, 1.8),
  ],
  look: { ...WHITE_CARD, title: '#43281D', footText: '#6A4434', card: '#FFFCF9', rule: '#EFE3DA' },
};
