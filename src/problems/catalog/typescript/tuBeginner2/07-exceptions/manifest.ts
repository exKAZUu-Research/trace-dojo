// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'typescriptChallengeII7ValidateBeforeMove',
  'typescriptChallengeII7PartialProgress',
  'typescriptChallengeII7SkippedTrySuffix',
  'typescriptChallengeII7LocalRecovery',
  'typescriptChallengeII7RethrowHeading',
  'typescriptChallengeII7SecondRequestRejected',
  'typescriptChallengeII7BudgetException',
  'typescriptChallengeII7CatchEachIteration',
  'typescriptChallengeII7CatchWholeLoop',
  'typescriptChallengeII7TranslatedException',
] as const;

export const exceptions = defineLecture({
  id: 'exceptions',
  title: '例外',
  problems,
  main: [
    publishedRegular('typescriptException1'),
    publishedRegular('typescriptException2'),
    publishedRegular('typescriptException3'),
    publishedRegular('typescriptException4'),
    publishedRegular('typescriptException5'),
    publishedRegular('typescriptCustomException1'),
    publishedRegular('typescriptCustomException2'),
    publishedRegular('typescriptCustomException3'),
    publishedRegular('typescriptCustomException4'),
    publishedRegular('typescriptCustomException5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
