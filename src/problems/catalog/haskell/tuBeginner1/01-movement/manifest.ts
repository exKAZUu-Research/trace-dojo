// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'haskellChallengeI1ForkReturn',
  'haskellChallengeI1BackwardEast',
  'haskellChallengeI1OpenArch',
  'haskellChallengeI1OffsetNotch',
  'haskellChallengeI1CrossbarRetreat',
  'haskellChallengeI1ReverseHook',
] as const;

export const movement = defineLecture({
  id: 'movement',
  title: '逐次実行',
  problems,
  main: [
    publishedRegular('haskellStraight'),
    publishedRegular('haskellStepBack'),
    publishedRegular('haskellStepBackAndOn'),
    publishedRegular('haskellTurnRight'),
    publishedRegular('haskellTurnLeftAndRight'),
    publishedRegular('haskellZigzag'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
