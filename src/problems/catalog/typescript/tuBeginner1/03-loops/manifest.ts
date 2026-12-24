// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'typescriptChallengeI3CountdownRetreat',
  'typescriptChallengeI3StrideCounter',
  'typescriptChallengeI3ConsumedBudget',
  'typescriptChallengeI3AccumulatedOrigin',
  'typescriptChallengeI3MultiplicativeStop',
  'typescriptChallengeI3ChainedLoops',
  'typescriptChallengeI3ShrinkingLimit',
  'typescriptChallengeI3PreupdatedBudget',
  'typescriptChallengeI3RemainderOrigin',
  'typescriptChallengeI3ZeroPassSection',
] as const;

export const loops = defineLecture({
  id: 'loops',
  title: '繰り返し',
  problems,
  main: [
    publishedRegular('typescriptWhile1'),
    publishedRegular('typescriptWhile2'),
    publishedRegular('typescriptWhile3'),
    publishedRegular('typescriptWhile4'),
    publishedRegular('typescriptFor1'),
    publishedRegular('typescriptFor2'),
    publishedRegular('typescriptFor3'),
    publishedRegular('typescriptFor4'),
    publishedRegular('typescriptFor5'),
    publishedRegular('typescriptFor6'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
