import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'zigChallengeI1ForkReturn',
  'zigChallengeI1BackwardEast',
  'zigChallengeI1OffsetNotch',
  'zigChallengeI1ReverseHook',
  'zigChallengeI1BackwardCorner',
] as const;

export const movement = defineLecture({
  id: 'movement',
  title: '逐次実行',
  problems,
  main: [
    publishedRegular('zigStraight'),
    publishedRegular('zigStepBack'),
    publishedRegular('zigTurnRight'),
    publishedRegular('zigTurnLeftAndRight'),
    publishedRegular('zigStairs'),
    publishedRegular('zigTurnAround'),
    publishedRegular('zigSidewaysBack'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
