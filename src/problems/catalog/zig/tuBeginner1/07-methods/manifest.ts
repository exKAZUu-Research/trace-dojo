// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'zigChallengeI7ValueSnapshot',
  'zigChallengeI7ObjectMutation',
  'zigChallengeI7ReturnedBudget',
  'zigChallengeI7EarlyReturnGuard',
  'zigChallengeI7ArgumentOrder',
  'zigChallengeI7NestedComposition',
  'zigChallengeI7LocalShadow',
] as const;

export const methods = defineLecture({
  id: 'methods',
  title: '関数',
  problems,
  main: [
    publishedRegular('zigFunction1'),
    publishedRegular('zigFunction2'),
    publishedRegular('zigFunction3'),
    publishedRegular('zigFunction4'),
    publishedRegular('zigReturn1'),
    publishedRegular('zigReturn2'),
    publishedRegular('zigReturn3'),
    publishedRegular('zigReturn4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
