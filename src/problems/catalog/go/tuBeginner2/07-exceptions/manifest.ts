import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'goChallengeII7ValidateBeforeMove',
  'goChallengeII7PartialProgress',
  'goChallengeII7LocalRecovery',
  'goChallengeII7RethrowHeading',
  'goChallengeII7SecondRequestRejected',
  'goChallengeII7BudgetException',
  'goChallengeII7CatchEachIteration',
  'goChallengeII7CatchWholeLoop',
  'goChallengeII7TranslatedException',
] as const;

export const exceptions = defineLecture({
  id: 'exceptions',
  title: 'エラー処理',
  problems,
  main: [
    publishedRegular('goException1'),
    publishedRegular('goException2'),
    publishedRegular('goException3'),
    publishedRegular('goException4'),
    publishedRegular('goException5'),
    publishedRegular('goOriginalException1'),
    publishedRegular('goOriginalException2'),
    publishedRegular('goOriginalException3'),
    publishedRegular('goOriginalException4'),
    publishedRegular('goOriginalException5'),
  ],
  challenge: {
    regular: challenges,
    fillInBlank: challenges,
    bugFix: challenges,
  },
});
