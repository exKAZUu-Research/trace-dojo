// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'pythonChallengeI6DropBelow',
  'pythonChallengeI6BreakFirst',
  'pythonChallengeI6BreakLast',
  'pythonChallengeI6InnerOnly',
  'pythonChallengeI6SkippedSubtraction',
  'pythonChallengeI6LastOneSkipped',
  'pythonChallengeI6SkipAndQuit',
  'pythonChallengeI6TurnAtWall',
  'pythonChallengeI6InnerSkip',
  'pythonChallengeI6MatchThenBreak',
] as const;

export const jumps = defineLecture({
  id: 'jumps',
  title: '繰り返しの制御',
  problems,
  main: [
    publishedRegular('pythonBreak1'),
    publishedRegular('pythonBreak2'),
    publishedRegular('pythonBreak3'),
    publishedRegular('pythonBreak4'),
    publishedRegular('pythonBreak5'),
    publishedRegular('pythonContinue1'),
    publishedRegular('pythonContinue2'),
    publishedRegular('pythonContinue3'),
    publishedRegular('pythonContinue4'),
    publishedRegular('pythonContinue5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
