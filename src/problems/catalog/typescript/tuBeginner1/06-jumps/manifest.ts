// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'typescriptChallengeI6DropBelow',
  'typescriptChallengeI6BreakFirst',
  'typescriptChallengeI6BreakLast',
  'typescriptChallengeI6InnerOnly',
  'typescriptChallengeI6SkippedSubtraction',
  'typescriptChallengeI6LastOneSkipped',
  'typescriptChallengeI6SkipAndQuit',
  'typescriptChallengeI6TurnAtWall',
  'typescriptChallengeI6InnerSkip',
  'typescriptChallengeI6SwitchThenBreak',
] as const;

export const jumps = defineLecture({
  id: 'jumps',
  title: '繰り返しの制御',
  problems,
  main: [
    publishedRegular('typescriptBreak1'),
    publishedRegular('typescriptBreak2'),
    publishedRegular('typescriptBreak3'),
    publishedRegular('typescriptBreak4'),
    publishedRegular('typescriptBreak5'),
    publishedRegular('typescriptContinue1'),
    publishedRegular('typescriptContinue2'),
    publishedRegular('typescriptContinue3'),
    publishedRegular('typescriptContinue4'),
    publishedRegular('typescriptContinue5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
