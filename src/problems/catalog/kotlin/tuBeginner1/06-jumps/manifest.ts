// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'kotlinChallengeI6ThresholdBreak',
  'kotlinChallengeI6BreakBeforeAction',
  'kotlinChallengeI6BreakAfterAction',
  'kotlinChallengeI6InnerBreak',
  'kotlinChallengeI6SkippedSum',
  'kotlinChallengeI6ProgressBeforeContinue',
  'kotlinChallengeI6SkipThenStop',
  'kotlinChallengeI6GuardedExit',
  'kotlinChallengeI6InnerContinue',
  'kotlinChallengeI6SwitchAndLoopExit',
] as const;

export const jumps = defineLecture({
  id: 'jumps',
  title: '繰り返しの制御',
  problems,
  main: [
    publishedRegular('kotlinBreak1'),
    publishedRegular('kotlinBreak2'),
    publishedRegular('kotlinBreak3'),
    publishedRegular('kotlinBreak5'),
    publishedRegular('kotlinContinue1'),
    publishedRegular('kotlinContinue2'),
    publishedRegular('kotlinContinue3'),
    publishedRegular('kotlinContinue4'),
    publishedRegular('kotlinContinue5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
