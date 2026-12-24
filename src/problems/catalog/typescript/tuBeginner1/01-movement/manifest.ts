import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'typescriptChallengeI1LowBranch',
  'typescriptChallengeI1BackwardStairs',
  'typescriptChallengeI1TallGate',
  'typescriptChallengeI1SideBump',
  'typescriptChallengeI1CrossSign',
  'typescriptChallengeI1HookTip',
  'typescriptChallengeI1StairPause',
  'typescriptChallengeI1FoldedPath',
  'typescriptChallengeI1InwardBackward',
] as const;

export const movement = defineLecture({
  id: 'movement',
  title: '逐次実行',
  problems,
  main: [
    publishedRegular('typescriptStraight'),
    publishedRegular('typescriptStepBack'),
    publishedRegular('typescriptTurnOnTheWay'),
    publishedRegular('typescriptTurnLeft'),
    publishedRegular('typescriptStairs'),
    publishedRegular('typescriptBackAfterTurns'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
