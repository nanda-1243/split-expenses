/** Plain paper: the words, a lot of room, and one dot of colour. */
import { circle } from '../node';
import { quietHeading } from './calm';
import { WHITE_CARD, type Scene } from './scene';

export const paper: Scene = {
  id: 'paper',
  name: 'Plain paper',
  sky: [[0, '#F6F4EF'], [1, '#F6F4EF']],
  land: [[0, '#F6F4EF'], [1, '#F6F4EF']],
  top: [],
  foot: [circle(180, 58, 3.4, '#C8553D')],
  look: { ...WHITE_CARD, title: '#22242A', footText: '#62646C', rule: '#EAE7E0' },
  heading: quietHeading({ ink: '#22242A', soft: '#62646C', lift: 82, y: 36 }),
};
