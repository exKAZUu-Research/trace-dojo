// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'cChallengeI5OverlappingRanges',
  'cChallengeI5DescendingCategories',
  'cChallengeI5ComputedSelector',
  'cChallengeI5GroupedState',
  'cChallengeI5DefaultTransition',
  'cChallengeI5CaseSequence',
  'cChallengeI5SwitchThenCondition',
  'cChallengeI5AssignmentPriority',
  'cChallengeI5NestedSelection',
  'cChallengeI5StateCycle',
] as const;

export const selection = defineLecture({
  id: 'selection',
  title: '多分岐',
  problems,
  main: [
    publishedRegular('cElseIf1'),
    publishedRegular('cElseIf2'),
    publishedRegular('cElseIf3'),
    publishedRegular('cElseIf4'),
    publishedRegular('cSwitch1'),
    publishedRegular('cSwitch2'),
    publishedRegular('cSwitch3'),
    publishedRegular('cSwitch4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
