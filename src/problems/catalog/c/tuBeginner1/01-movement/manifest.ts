import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'cChallengeI1ForkReturn',
  'cChallengeI1BackwardEast',
  'cChallengeI1OpenArch',
  'cChallengeI1OffsetNotch',
  'cChallengeI1InwardSpiral',
  'cChallengeI1OpposedArms',
] as const;

export const movement = defineLecture({
  id: 'movement',
  title: '逐次実行',
  problems,
  main: [
    publishedRegular('cStraight'),
    publishedRegular('cStepBack'),
    publishedRegular('cTurnRight'),
    publishedRegular('cTurnLeftAndRight'),
    publishedRegular('cTurnAndStepBack'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
