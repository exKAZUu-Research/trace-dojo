// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'phpChallengeII7ValidateBeforeMove',
  'phpChallengeII7LocalRecovery',
  'phpChallengeII7TranslatedException',
  'phpChallengeII7BudgetException',
  'phpChallengeII7PassedToOuter',
  'phpChallengeII7CarriedValue',
  'phpChallengeII7FinallyAfterReturn',
  'phpChallengeII7DivisionByZero',
] as const;

export const exceptions = defineLecture({
  id: 'exceptions',
  title: '例外',
  problems,
  main: [
    publishedRegular('phpException1'),
    publishedRegular('phpException2'),
    publishedRegular('phpException3'),
    publishedRegular('phpException4'),
    publishedRegular('phpOriginalException1'),
    publishedRegular('phpOriginalException2'),
    publishedRegular('phpOriginalException3'),
    publishedRegular('phpOriginalException4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
