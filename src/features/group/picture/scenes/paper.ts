/** Plain paper: the words, a lot of room, and one dot of colour, the Minimal theme's red. */
import { circle } from '../node';
import { quietHeading } from './calm';
import { WHITE_CARD, type Scene } from './scene';

export const paper: Scene = {
  id: 'paper',
  name: 'Plain paper',
  sky: [[0, '#F4F4F3'], [1, '#F4F4F3']],
  land: [[0, '#F4F4F3'], [1, '#F4F4F3']],
  top: [],
  foot: [circle(180, 58, 3.4, '#D0310F')],
  look: { ...WHITE_CARD, title: '#0A0A0A', footText: '#5E5E60', text: '#0A0A0A', rule: '#E3E3E3' },
  heading: quietHeading({ ink: '#0A0A0A', soft: '#5E5E60', lift: 82, y: 36 }),
};
