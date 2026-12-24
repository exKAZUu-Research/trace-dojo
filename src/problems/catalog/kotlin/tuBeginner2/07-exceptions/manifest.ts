// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'kotlinChallengeII7ValidateBeforeMove',
  'kotlinChallengeII7PartialProgress',
  'kotlinChallengeII7SkippedTrySuffix',
  'kotlinChallengeII7LocalRecovery',
  'kotlinChallengeII7RethrowHeading',
  'kotlinChallengeII7SecondRequestRejected',
  'kotlinChallengeII7BudgetException',
  'kotlinChallengeII7CatchEachIteration',
  'kotlinChallengeII7CatchWholeLoop',
  'kotlinChallengeII7TranslatedException',
] as const;

export const exceptions = defineLecture({
  id: 'exceptions',
  title: '例外',
  problems,
  main: [
    publishedRegular('kotlinException1'),
    publishedRegular('kotlinException2'),
    publishedRegular('kotlinException3'),
    publishedRegular('kotlinException4'),
    publishedRegular('kotlinException5'),
    publishedRegular('kotlinOriginalException1'),
    publishedRegular('kotlinOriginalException2'),
    publishedRegular('kotlinOriginalException3'),
    publishedRegular('kotlinOriginalException4'),
    publishedRegular('kotlinOriginalException5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
