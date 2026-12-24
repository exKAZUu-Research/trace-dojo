// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'haskellChallengeI6ThresholdStop',
  'haskellChallengeI6StopBeforeAction',
  'haskellChallengeI6StopAfterAction',
  'haskellChallengeI6InnerStop',
  'haskellChallengeI6TwoConditions',
  'haskellChallengeI6TurnAtWall',
] as const;

export const jumps = defineLecture({
  id: 'jumps',
  title: '再帰の止め方と飛ばし方',
  problems,
  main: [
    publishedRegular('haskellStopAtWall'),
    publishedRegular('haskellStopEitherCheck'),
    publishedRegular('haskellStopInsideForM'),
    publishedRegular('haskellSkipFirst'),
    publishedRegular('haskellNextCall'),
    publishedRegular('haskellSkipInNestedForM'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
