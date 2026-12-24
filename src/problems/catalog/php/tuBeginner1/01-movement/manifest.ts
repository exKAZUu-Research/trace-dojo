import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'phpChallengeI1ForkReturn',
  'phpChallengeI1BackwardCorner',
  'phpChallengeI1Enclosure',
  'phpChallengeI1Crossing',
  'phpChallengeI1OpposedArms',
  'phpChallengeI1ReverseHook',
] as const;

export const movement = defineLecture({
  id: 'movement',
  title: '逐次実行',
  problems,
  main: [
    publishedRegular('phpStraight'),
    publishedRegular('phpStepBack'),
    publishedRegular('phpTurnRight'),
    publishedRegular('phpTurnLeftStepBack'),
    publishedRegular('phpStairs'),
    publishedRegular('phpTurnAround'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
