// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'dartChallengeI6ThresholdBreak',
  'dartChallengeI6BreakAfterAction',
  'dartChallengeI6InnerBreak',
  'dartChallengeI6SkippedSum',
  'dartChallengeI6ProgressBeforeContinue',
  'dartChallengeI6SkipThenStop',
  'dartChallengeI6GuardedExit',
  'dartChallengeI6SwitchAndLoopExit',
] as const;

export const jumps = defineLecture({
  id: 'jumps',
  title: '繰り返しの制御',
  problems,
  main: [
    publishedRegular('dartBreak1'),
    publishedRegular('dartBreak2'),
    publishedRegular('dartBreak4'),
    publishedRegular('dartBreak5'),
    publishedRegular('dartContinue1'),
    publishedRegular('dartContinue2'),
    publishedRegular('dartContinue3'),
    publishedRegular('dartContinue4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
