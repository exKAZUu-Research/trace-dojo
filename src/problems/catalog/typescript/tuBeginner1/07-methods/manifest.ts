// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'typescriptChallengeI7ValueSnapshot',
  'typescriptChallengeI7ObjectMutation',
  'typescriptChallengeI7ReturnedBudget',
  'typescriptChallengeI7EarlyReturnGuard',
  'typescriptChallengeI7ArgumentOrder',
  'typescriptChallengeI7NestedComposition',
  'typescriptChallengeI7ReturnSkipsSuffix',
  'typescriptChallengeI7LocalShadow',
  'typescriptChallengeI7PredicateAction',
  'typescriptChallengeI7CarriedReturn',
] as const;

export const methods = defineLecture({
  id: 'methods',
  title: '関数',
  problems,
  main: [
    publishedRegular('typescriptFunction1'),
    publishedRegular('typescriptFunction2'),
    publishedRegular('typescriptFunction3'),
    publishedRegular('typescriptFunction4'),
    publishedRegular('typescriptFunction5'),
    publishedRegular('typescriptReturn1'),
    publishedRegular('typescriptReturn2'),
    publishedRegular('typescriptReturn3'),
    publishedRegular('typescriptReturn4'),
    publishedRegular('typescriptReturn5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
