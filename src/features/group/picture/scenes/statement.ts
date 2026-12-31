/** Like a page from a bank: a navy head, the total at the end of its line, a pale page. The Professional theme's colours. */
import { rect } from '../node';
import { quietHeading } from './calm';
import { FOOT, WHITE_CARD, type Scene } from './scene';

const NAVY = '#12264A';

export const statement: Scene = {
  id: 'statement',
  name: 'Statement',
  sky: [[0, NAVY], [1, NAVY]],
  land: [[0, '#EFF3F8'], [1, '#EFF3F8']],
  top: [],
  foot: [rect(0, FOOT - 12, 360, 12, NAVY), rect(22, FOOT - 12, 54, 3, '#8FB4FF'), rect(22, 44, 316, 1, '#CDD5E0')],
  look: { ...WHITE_CARD, title: '#FFFFFF', footText: '#4A5872', text: '#16213A', muted: '#56617A', rule: '#DEE4EC' },
  heading: quietHeading({ ink: '#FFFFFF', soft: '#B7C5DE', lift: 60, y: 36, rule: '#3B5180', behind: () => [rect(22, 0, 54, 4, '#8FB4FF')] }),
};
