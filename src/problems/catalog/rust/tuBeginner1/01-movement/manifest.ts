import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rustChallengeI1ForkReturn',
  'rustChallengeI1BackwardEast',
  'rustChallengeI1OpenArch',
  'rustChallengeI1OffsetNotch',
  'rustChallengeI1ReverseHook',
  'rustChallengeI1OpposedArms',
  'rustChallengeI1BackwardCorner',
] as const;

export const movement = defineLecture({
  id: 'movement',
  title: '逐次実行',
  problems,
  main: [
    publishedRegular('rustStraight'),
    publishedRegular('rustStepBack'),
    publishedRegular('rustTurnRight'),
    publishedRegular('rustTurnLeftAndRight'),
    publishedRegular('rustTurnAround'),
    publishedRegular('rustTurnLeftAndRight3'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
