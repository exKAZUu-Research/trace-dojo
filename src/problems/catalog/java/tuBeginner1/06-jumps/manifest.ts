// code-gauge-allow-file duplicateLines -- Each lecture independently orders its main, practice and challenge problems so authors can change one teaching plan in isolation.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'challengeI6ThresholdBreak',
  'challengeI6BreakBeforeAction',
  'challengeI6BreakAfterAction',
  'challengeI6InnerBreak',
  'challengeI6SkippedSum',
  'challengeI6ProgressBeforeContinue',
  'challengeI6SkipThenStop',
  'challengeI6GuardedExit',
  'challengeI6InnerContinue',
  'challengeI6SwitchAndLoopExit',
] as const;

export const jumps = defineLecture({
  problems,
  main: [
    publishedRegular('break1'),
    publishedRegular('break2'),
    publishedRegular('break3'),
    publishedRegular('break4'),
    publishedRegular('break5'),
    publishedRegular('continue1'),
    publishedRegular('continue2'),
    publishedRegular('continue3'),
    publishedRegular('continue4'),
    publishedRegular('continue5'),
  ],
  practice: {
    regular: [
      'practiceEasyV1Beginner1L6StopBeforeTurnV1',
      'practiceEasyV1Beginner1L6StopBeforeTurnV2',
      'practiceEasyV1Beginner1L6StopBeforeTurnV3',
      'practiceEasyV1Beginner1L6SkipTurnV1',
      'practiceEasyV1Beginner1L6SkipTurnV2',
      'practiceEasyV1Beginner1L6SkipTurnV3',
      'practiceEasyV1Beginner1L6ContinueUpdateV1',
      'practiceEasyV1Beginner1L6ContinueUpdateV2',
      'practiceEasyV1Beginner1L6ContinueUpdateV3',
    ],
  },
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
