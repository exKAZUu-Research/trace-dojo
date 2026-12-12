// code-gauge-allow-file duplicateLines -- Each lecture independently orders its main, practice and challenge problems so authors can change one teaching plan in isolation.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'challengeI1ForkReturn',
  'challengeI1BackwardEast',
  'challengeI1OpenArch',
  'challengeI1OffsetNotch',
  'challengeI1CrossbarRetreat',
  'challengeI1ReverseHook',
  'challengeI1StairRollback',
  'challengeI1BracketBranch',
  'challengeI1OpposedArms',
  'challengeI1BackwardCorner',
] as const;

export const movement = defineLecture({
  problems,
  main: [
    publishedRegular('straight'),
    publishedRegular('straight2'),
    publishedRegular('stepBack'),
    publishedRegular('stepBack2'),
    publishedRegular('turnRight'),
    publishedRegular('turnRight2'),
    publishedRegular('turnLeftAndRight'),
    publishedRegular('turnLeftAndRight2'),
    publishedRegular('turnLeftAndRight3'),
    publishedRegular('turnLeftAndRight4'),
  ],
  practice: {
    regular: [
      'practiceEasyV1Beginner1L1TerminalTurnV1',
      'practiceEasyV1Beginner1L1TerminalTurnV2',
      'practiceEasyV1Beginner1L1TerminalTurnV3',
      'practiceEasyV1Beginner1L1FinishBackwardV1',
      'practiceEasyV1Beginner1L1FinishBackwardV2',
      'practiceEasyV1Beginner1L1FinishBackwardV3',
      'practiceEasyV1Beginner1L1OppositeBackwardV1',
      'practiceEasyV1Beginner1L1OppositeBackwardV2',
      'practiceEasyV1Beginner1L1OppositeBackwardV3',
    ],
  },
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
