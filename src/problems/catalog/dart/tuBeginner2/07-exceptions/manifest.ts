import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'dartChallengeII7ValidateBeforeMove',
  'dartChallengeII7LocalRecovery',
  'dartChallengeII7RethrowHeading',
  'dartChallengeII7BudgetException',
  'dartChallengeII7CatchEachIteration',
  'dartChallengeII7TranslatedException',
] as const;

export const exceptions = defineLecture({
  id: 'exceptions',
  title: '例外',
  problems,
  main: [
    publishedRegular('dartException1'),
    publishedRegular('dartException2'),
    publishedRegular('dartExceptionParse'),
    publishedRegular('dartException4'),
    publishedRegular('dartOriginalException1'),
    publishedRegular('dartOriginalException2'),
    publishedRegular('dartOriginalException3'),
    publishedRegular('dartOriginalException5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
