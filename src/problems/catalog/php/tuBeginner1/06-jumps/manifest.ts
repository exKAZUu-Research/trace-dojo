// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'phpChallengeI6ThresholdBreak',
  'phpChallengeI6StoppedCounter',
  'phpChallengeI6SkippedSum',
  'phpChallengeI6ProgressBeforeContinue',
  'phpChallengeI6SkipThenStop',
  'phpChallengeI6SwitchAndLoopExit',
  'phpChallengeI6CombinedConditions',
] as const;

export const jumps = defineLecture({
  id: 'jumps',
  title: '繰り返しの制御',
  problems,
  main: [
    publishedRegular('phpBreak1'),
    publishedRegular('phpBreak2'),
    publishedRegular('phpBreak3'),
    publishedRegular('phpBreak4'),
    publishedRegular('phpContinue1'),
    publishedRegular('phpContinue2'),
    publishedRegular('phpContinue3'),
    publishedRegular('phpContinue4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
