// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'haskellChallengeI3CountdownRetreat',
  'haskellChallengeI3StrideCounter',
  'haskellChallengeI3ConsumedBudget',
  'haskellChallengeI3MultiplicativeStop',
  'haskellChallengeI3ShrinkingLimit',
  'haskellChallengeI3ZeroPassSection',
] as const;

export const loops = defineLecture({
  id: 'loops',
  title: '再帰とforM_',
  problems,
  main: [
    publishedRegular('haskellRecursion'),
    publishedRegular('haskellRecursionCountUp'),
    publishedRegular('haskellRecursionToWall'),
    publishedRegular('haskellForM'),
    publishedRegular('haskellForMTurn'),
    publishedRegular('haskellMapM'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
