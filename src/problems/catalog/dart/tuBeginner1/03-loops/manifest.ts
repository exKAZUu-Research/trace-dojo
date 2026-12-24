// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'dartChallengeI3StrideCounter',
  'dartChallengeI3ConsumedBudget',
  'dartChallengeI3MultiplicativeStop',
  'dartChallengeI3ChainedLoops',
  'dartChallengeI3ShrinkingLimit',
  'dartChallengeI3RemainderOrigin',
  'dartChallengeI3ZeroPassSection',
] as const;

export const loops = defineLecture({
  id: 'loops',
  title: '繰り返し',
  problems,
  main: [
    publishedRegular('dartWhile1'),
    publishedRegular('dartWhile2'),
    publishedRegular('dartWhile3'),
    publishedRegular('dartWhile5'),
    publishedRegular('dartFor1'),
    publishedRegular('dartFor4'),
    publishedRegular('dartFor5'),
    publishedRegular('dartFor6'),
    publishedRegular('dartFor7'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
