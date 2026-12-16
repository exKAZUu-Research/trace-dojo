// code-gauge-allow-file duplicateLines -- Each lecture independently orders its main, practice and challenge problems so authors can change one teaching plan in isolation.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'challengeI5OverlappingRanges',
  'challengeI5DescendingCategories',
  'challengeI5ComputedSelector',
  'challengeI5GroupedState',
  'challengeI5DefaultTransition',
  'challengeI5CaseSequence',
  'challengeI5SwitchThenCondition',
  'challengeI5AssignmentPriority',
  'challengeI5NestedSelection',
  'challengeI5StateCycle',
] as const;

export const selection = defineLecture({
  problems,
  main: [
    publishedRegular('elseIf1'),
    publishedRegular('elseIf2'),
    publishedRegular('elseIf3'),
    publishedRegular('elseIf4'),
    publishedRegular('elseIf5'),
    publishedRegular('switch1'),
    publishedRegular('switch2'),
    publishedRegular('switch3'),
    publishedRegular('switch4'),
    publishedRegular('switch5'),
  ],
  practice: {
    regular: [
      'practiceEasyV1Beginner1L5EitherDirectionV1',
      'practiceEasyV1Beginner1L5EitherDirectionV2',
      'practiceEasyV1Beginner1L5EitherDirectionV3',
      'practiceEasyV1Beginner1L5ThreeChoicesV1',
      'practiceEasyV1Beginner1L5ThreeChoicesV2',
      'practiceEasyV1Beginner1L5ThreeChoicesV3',
      'practiceEasyV1Beginner1L5SingleSwitchV1',
      'practiceEasyV1Beginner1L5SingleSwitchV2',
      'practiceEasyV1Beginner1L5SingleSwitchV3',
    ],
  },
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
