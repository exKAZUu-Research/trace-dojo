// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'goChallengeI5OverlappingRanges',
  'goChallengeI5DescendingCategories',
  'goChallengeI5ComputedSelector',
  'goChallengeI5GroupedState',
  'goChallengeI5DefaultTransition',
  'goChallengeI5CaseSequence',
  'goChallengeI5SwitchThenCondition',
  'goChallengeI5AssignmentPriority',
  'goChallengeI5NestedSelection',
  'goChallengeI5StateCycle',
] as const;

export const selection = defineLecture({
  id: 'selection',
  title: '多分岐',
  problems,
  main: [
    publishedRegular('goElseIf1'),
    publishedRegular('goElseIf2'),
    publishedRegular('goElseIf3'),
    publishedRegular('goElseIf4'),
    publishedRegular('goSwitch1'),
    publishedRegular('goSwitch2'),
    publishedRegular('goSwitch3'),
    publishedRegular('goSwitch4'),
    publishedRegular('goSwitch5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
