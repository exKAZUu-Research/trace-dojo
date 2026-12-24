// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'cChallengeII7ValidateBeforeMove',
  'cChallengeII7PartialProgress',
  'cChallengeII7RethrowHeading',
  'cChallengeII7SecondRequestRejected',
  'cChallengeII7CatchEachIteration',
  'cChallengeII7CatchWholeLoop',
  'cChallengeII7TranslatedError',
  'cChallengeII7NullResult',
] as const;

export const exceptions = defineLecture({
  id: 'exceptions',
  title: 'エラー処理',
  problems,
  main: [
    publishedRegular('cException1'),
    publishedRegular('cException2'),
    publishedRegular('cException4'),
    publishedRegular('cNotFound'),
    publishedRegular('cOriginalException3'),
    publishedRegular('cOriginalException4'),
    publishedRegular('cOriginalException5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
