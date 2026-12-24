// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'bashChallengeII7ValidateBeforeMove',
  'bashChallengeII7PartialProgress',
  'bashChallengeII7LocalRecovery',
  'bashChallengeII7BudgetException',
  'bashChallengeII7CatchEachIteration',
  'bashChallengeII7CatchWholeLoop',
  'bashChallengeII7TranslatedException',
] as const;

export const exceptions = defineLecture({
  id: 'exceptions',
  title: '終了ステータスとエラー処理',
  problems,
  main: [
    publishedRegular('bashStatus1'),
    publishedRegular('bashStatus2'),
    publishedRegular('bashStatus3'),
    publishedRegular('bashStatus4'),
    publishedRegular('bashErrorKind1'),
    publishedRegular('bashErrorKind2'),
    publishedRegular('bashErrorKind3'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
