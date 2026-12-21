import { chapter } from '../chapter';
import { problems } from './problems';

export const templates = chapter(problems, {
  id: 'templates',
  title: '標準ライブラリのテンプレート',
  regular: ['inferArguments', 'specifyArguments', 'pairTypes', 'vectorTypes', 'nestedTypes'],
  fillInBlank: ['selectFunction', 'typedFunction', 'pairedValuesByType', 'vectorType', 'pairList'],
  bugFix: ['compareValues', 'explicitType', 'pairFields', 'vectorDivision', 'pairSum'],
  basic: ['pickLimit', 'typedMinimum', 'singlePair'],
  applied: ['twoCandidates', 'twoHalves', 'changedPair', 'vectorChoice'],
  advanced: ['pairFilter', 'rangeChoice', 'typedSum'],
});
