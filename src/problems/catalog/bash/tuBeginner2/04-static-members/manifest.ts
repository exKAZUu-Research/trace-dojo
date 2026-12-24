// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'bashChallengeII4ConstructionTotal',
  'bashChallengeII4CommonBudget',
  'bashChallengeII4DefaultSnapshot',
  'bashChallengeII4ResetShared',
  'bashChallengeII4PairUtility',
  'bashChallengeII4LocalAndGlobal',
  'bashChallengeII4OffsetReturn',
] as const;

export const staticMembers = defineLecture({
  id: 'staticMembers',
  title: 'グローバル変数と共通の関数',
  problems,
  main: [
    publishedRegular('bashCommonFunction1'),
    publishedRegular('bashCommonFunction2'),
    publishedRegular('bashCommonFunction3'),
    publishedRegular('bashGlobalVariable1'),
    publishedRegular('bashGlobalVariable2'),
    publishedRegular('bashGlobalVariable3'),
    publishedRegular('bashGlobalVariable4'),
    publishedRegular('bashGlobalVariable5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
