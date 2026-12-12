// code-gauge-allow-file duplicateLines -- Each lecture independently orders its main, practice and challenge problems so authors can change one teaching plan in isolation.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'challengeI3CountdownRetreat',
  'challengeI3StrideCounter',
  'challengeI3ConsumedBudget',
  'challengeI3AccumulatedOrigin',
  'challengeI3MultiplicativeStop',
  'challengeI3ChainedLoops',
  'challengeI3ShrinkingLimit',
  'challengeI3PreupdatedBudget',
  'challengeI3RemainderOrigin',
  'challengeI3ZeroPassSection',
] as const;

export const loops = defineLecture({
  problems,
  main: [
    publishedRegular('while1'),
    publishedRegular('while2'),
    publishedRegular('while3'),
    publishedRegular('while4'),
    publishedRegular('while5'),
    publishedRegular('for1'),
    publishedRegular('for2'),
    publishedRegular('for3'),
    publishedRegular('for4'),
    publishedRegular('for5'),
    publishedRegular('for6'),
    publishedRegular('for7'),
  ],
  practice: {
    regular: [
      'practiceEasyV1Beginner1L3CountdownV1',
      'practiceEasyV1Beginner1L3CountdownV2',
      'practiceEasyV1Beginner1L3CountdownV3',
      'practiceEasyV1Beginner1L3RepeatedTurnV1',
      'practiceEasyV1Beginner1L3RepeatedTurnV2',
      'practiceEasyV1Beginner1L3RepeatedTurnV3',
      'practiceEasyV1Beginner1L3RepeatedIncrementV1',
      'practiceEasyV1Beginner1L3RepeatedIncrementV2',
      'practiceEasyV1Beginner1L3RepeatedIncrementV3',
    ],
  },
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
