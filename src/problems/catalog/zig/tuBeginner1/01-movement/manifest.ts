// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'zigChallengeI1ForkReturn',
  'zigChallengeI1BackwardEast',
  'zigChallengeI1OpenArch',
  'zigChallengeI1OffsetNotch',
  'zigChallengeI1ReverseHook',
  'zigChallengeI1OpposedArms',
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
