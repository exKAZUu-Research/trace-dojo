// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'bashChallengeI3CountdownRetreat',
  'bashChallengeI3ConsumedBudget',
  'bashChallengeI3MultiplicativeStop',
  'bashChallengeI3ChainedLoops',
  'bashChallengeI3ShrinkingLimit',
  'bashChallengeI3PreupdatedBudget',
  'bashChallengeI3ZeroPassSection',
  'bashChallengeI3ListDifference',
] as const;

export const loops = defineLecture({
  id: 'loops',
  title: '繰り返し',
  problems,
  main: [
    publishedRegular('bashWhile1'),
    publishedRegular('bashWhile2'),
    publishedRegular('bashWhile3'),
    publishedRegular('bashWhile4'),
    publishedRegular('bashFor1'),
    publishedRegular('bashFor2'),
    publishedRegular('bashFor3'),
    publishedRegular('bashFor4'),
    publishedRegular('bashFor5'),
    publishedRegular('bashFor6'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
