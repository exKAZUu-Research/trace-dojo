import { chapter } from '../chapter';
import { problems } from './problems';

export const variables = chapter(problems, {
  id: 'variables',
  title: '変数と演算',
  regular: ['keepValue', 'offset', 'divide', 'precedence', 'accumulate', 'unitChange'],
  fillInBlank: ['rememberX', 'constantGap', 'grouping', 'changeY', 'unitY'],
  bugFix: ['savedHeight', 'area', 'halves', 'shiftX', 'unitX'],
  basic: ['width', 'height', 'singleStep'],
  applied: ['twoOffsets', 'tileGroups', 'savedSteps', 'shiftBoth'],
  advanced: ['changingSum', 'betweenSteps', 'pairedCoordinates'],
});
