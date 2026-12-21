import { chapter } from '../chapter';
import { problems } from './problems';

export const branches = chapter(problems, {
  id: 'branches',
  title: '条件分岐',
  regular: ['movementFlag', 'storedComparison', 'eitherPath', 'combineFlags', 'threePaths'],
  fillInBlank: ['boolTurn', 'atLimit', 'chooseByCount', 'gateFlags', 'chooseLane'],
  bugFix: ['boolGo', 'checkLimit', 'checkTurn', 'checkTogether', 'checkOrder'],
  basic: ['goFlag', 'sameSize', 'twoSignals'],
  applied: ['stepLimit', 'wordBranch', 'readyFlags', 'stepChoice'],
  advanced: ['branchUpdate', 'branchSequence', 'branchInside'],
});
