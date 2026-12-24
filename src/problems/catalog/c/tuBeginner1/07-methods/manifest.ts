// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'cChallengeI7ValueSnapshot',
  'cChallengeI7ObjectMutation',
  'cChallengeI7ReturnedBudget',
  'cChallengeI7EarlyReturnGuard',
  'cChallengeI7ArgumentOrder',
  'cChallengeI7NestedComposition',
  'cChallengeI7LocalShadow',
  'cChallengeI7PredicateAction',
  'cChallengeI7CarriedReturn',
] as const;

export const methods = defineLecture({
  id: 'methods',
  title: '関数',
  problems,
  main: [
    publishedRegular('cMethod1'),
    publishedRegular('cMethod3'),
    publishedRegular('cMethod4'),
    publishedRegular('cMethod5'),
    publishedRegular('cReturn1'),
    publishedRegular('cReturn2'),
    publishedRegular('cReturn3'),
    publishedRegular('cReturn4'),
    publishedRegular('cEarlyReturn'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
