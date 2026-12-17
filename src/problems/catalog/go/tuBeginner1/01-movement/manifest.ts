import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'goChallengeI1ForkReturn',
  'goChallengeI1BackwardEast',
  'goChallengeI1OpenArch',
  'goChallengeI1InwardSpiral',
  'goChallengeI1OpposedArms',
] as const;

export const movement = defineLecture({
  id: 'movement',
  title: '逐次実行',
  problems,
  main: [
    publishedRegular('goStraight'),
    publishedRegular('goStepBack'),
    publishedRegular('goTurnRight'),
    publishedRegular('goTurnLeftAndRight'),
    publishedRegular('goTurnAndStepBack'),
    publishedRegular('goTurnAround'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
