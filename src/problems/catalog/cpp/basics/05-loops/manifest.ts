import { chapter } from '../chapter';
import { problems } from './problems';

export const loops = chapter(problems, {
  id: 'loops',
  title: '繰り返し',
  regular: ['walkWhile', 'walkFor', 'turnDuring', 'stopDuring', 'skipDuring', 'twoLoops'],
  fillInBlank: ['whileLimit', 'forLimit', 'sumEach', 'endEach', 'omitEach'],
  bugFix: ['whileCount', 'forCount', 'branchTurn', 'earlyTurn', 'lateTurn'],
  basic: ['whileReverse', 'countTurns', 'countOffset'],
  applied: ['sumIndex', 'skipTurn', 'endTurn', 'moveWhen'],
  advanced: ['shiftEach', 'traceCorner', 'pairLoop'],
});
