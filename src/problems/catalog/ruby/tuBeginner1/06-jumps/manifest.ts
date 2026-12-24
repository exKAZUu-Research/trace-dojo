// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rubyChallengeI6ThresholdBreak',
  'rubyChallengeI6ShrinkingInnerLoop',
  'rubyChallengeI6SkippedSubtraction',
  'rubyChallengeI6SkipAndQuit',
  'rubyChallengeI6TurnAtWall',
  'rubyChallengeI6CaseThenBreak',
  'rubyChallengeI6StopFlag',
] as const;

export const jumps = defineLecture({
  id: 'jumps',
  title: '繰り返しの制御',
  problems,
  main: [
    publishedRegular('rubyBreak1'),
    publishedRegular('rubyBreak2'),
    publishedRegular('rubyBreak3'),
    publishedRegular('rubyBreak4'),
    publishedRegular('rubyNext1'),
    publishedRegular('rubyNext2'),
    publishedRegular('rubyNext3'),
    publishedRegular('rubyNext4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
