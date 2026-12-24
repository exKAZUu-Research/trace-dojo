// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'kotlinChallengeI7ValueSnapshot',
  'kotlinChallengeI7ObjectMutation',
  'kotlinChallengeI7ReturnedBudget',
  'kotlinChallengeI7EarlyReturnGuard',
  'kotlinChallengeI7ArgumentOrder',
  'kotlinChallengeI7NestedComposition',
  'kotlinChallengeI7ReturnSkipsSuffix',
  'kotlinChallengeI7LocalShadow',
  'kotlinChallengeI7PredicateAction',
  'kotlinChallengeI7CarriedReturn',
] as const;

export const methods = defineLecture({
  id: 'methods',
  title: '関数',
  problems,
  main: [
    publishedRegular('kotlinMethod1'),
    publishedRegular('kotlinMethod2'),
    publishedRegular('kotlinMethod3'),
    publishedRegular('kotlinMethod4'),
    publishedRegular('kotlinMethod5'),
    publishedRegular('kotlinReturn1'),
    publishedRegular('kotlinReturn2'),
    publishedRegular('kotlinReturn3'),
    publishedRegular('kotlinReturn4'),
    publishedRegular('kotlinReturn5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
