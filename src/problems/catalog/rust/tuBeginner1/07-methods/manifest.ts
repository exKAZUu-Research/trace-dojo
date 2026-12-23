// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rustChallengeI7ValueSnapshot',
  'rustChallengeI7ReturnedBudget',
  'rustChallengeI7EarlyReturnGuard',
  'rustChallengeI7ArgumentOrder',
  'rustChallengeI7NestedComposition',
  'rustChallengeI7LocalShadow',
  'rustChallengeI7BranchResult',
] as const;

export const methods = defineLecture({
  id: 'methods',
  title: '関数',
  problems,
  main: [
    publishedRegular('rustMethod1'),
    publishedRegular('rustMethod3'),
    publishedRegular('rustMethod4'),
    publishedRegular('rustReturn1'),
    publishedRegular('rustReturn2'),
    publishedRegular('rustReturn3'),
    publishedRegular('rustReturnEarly'),
    publishedRegular('rustReturn4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
