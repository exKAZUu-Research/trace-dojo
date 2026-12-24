// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rustChallengeII7ValidateBeforeMove',
  'rustChallengeII7LocalRecovery',
  'rustChallengeII7BudgetException',
  'rustChallengeII7TranslatedException',
  'rustChallengeII7FindOption',
  'rustChallengeII7CountFailures',
  'rustChallengeII7FirstError',
] as const;

export const exceptions = defineLecture({
  id: 'exceptions',
  title: 'Resultによるエラー処理',
  problems,
  main: [
    publishedRegular('rustException1'),
    publishedRegular('rustException3'),
    publishedRegular('rustException4'),
    publishedRegular('rustResultValue'),
    publishedRegular('rustResultDefault'),
    publishedRegular('rustOriginalException3'),
    publishedRegular('rustErrorWithValue'),
    publishedRegular('rustOriginalException4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
