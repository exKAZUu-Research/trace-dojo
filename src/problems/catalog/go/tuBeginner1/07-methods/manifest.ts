// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'goChallengeI7ValueSnapshot',
  'goChallengeI7ObjectMutation',
  'goChallengeI7ReturnedBudget',
  'goChallengeI7EarlyReturnGuard',
  'goChallengeI7ArgumentOrder',
  'goChallengeI7NestedComposition',
  'goChallengeI7ReturnSkipsSuffix',
  'goChallengeI7LocalShadow',
  'goChallengeI7PredicateAction',
  'goChallengeI7CarriedReturn',
] as const;

export const methods = defineLecture({
  id: 'methods',
  title: '関数',
  problems,
  main: [
    publishedRegular('goMethod1'),
    publishedRegular('goMethod3'),
    publishedRegular('goMethod4'),
    publishedRegular('goMethod5'),
    publishedRegular('goReturn1'),
    publishedRegular('goReturn2'),
    publishedRegular('goReturn3'),
    publishedRegular('goReturn4'),
    publishedRegular('goMultipleReturn'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
