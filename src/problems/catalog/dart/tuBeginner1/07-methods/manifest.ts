// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'dartChallengeI7ValueSnapshot',
  'dartChallengeI7ObjectMutation',
  'dartChallengeI7ReturnedBudget',
  'dartChallengeI7EarlyReturnGuard',
  'dartChallengeI7ArgumentOrder',
  'dartChallengeI7NestedComposition',
  'dartChallengeI7LocalShadow',
] as const;

export const methods = defineLecture({
  id: 'methods',
  title: '関数',
  problems,
  main: [
    publishedRegular('dartMethod2'),
    publishedRegular('dartMethod3'),
    publishedRegular('dartMethod4'),
    publishedRegular('dartMethod5'),
    publishedRegular('dartReturn1'),
    publishedRegular('dartReturn2'),
    publishedRegular('dartReturn3'),
    publishedRegular('dartReturn4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
