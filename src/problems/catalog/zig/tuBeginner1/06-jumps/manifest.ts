// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'zigChallengeI6ThresholdBreak',
  'zigChallengeI6BreakBeforeAction',
  'zigChallengeI6InnerBreak',
  'zigChallengeI6SkippedSum',
  'zigChallengeI6ProgressBeforeContinue',
  'zigChallengeI6SkipThenStop',
  'zigChallengeI6GuardedExit',
  'zigChallengeI6OuterContinue',
] as const;

export const jumps = defineLecture({
  id: 'jumps',
  title: '繰り返しの制御',
  problems,
  main: [
    publishedRegular('zigBreak1'),
    publishedRegular('zigBreak2'),
    publishedRegular('zigBreak3'),
    publishedRegular('zigBreak4'),
    publishedRegular('zigBreak5'),
    publishedRegular('zigContinue1'),
    publishedRegular('zigContinue2'),
    publishedRegular('zigContinue3'),
    publishedRegular('zigContinue4'),
    publishedRegular('zigContinue5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
