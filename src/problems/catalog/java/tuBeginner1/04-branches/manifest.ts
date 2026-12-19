// code-gauge-allow-file duplicateLines -- Each lecture independently orders its main, practice and challenge problems so authors can change one teaching plan in isolation.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'challengeI4InnerCountdown',
  'challengeI4EmptyInnerPass',
  'challengeI4GridAccumulator',
  'challengeI4InnerAlternation',
  'challengeI4DependentStart',
  'challengeI4UpdatedCondition',
  'challengeI4IndependentConditions',
  'challengeI4NestedConditions',
  'challengeI4BranchAssignment',
  'challengeI4LaggedState',
] as const;

export const branches = defineLecture({
  problems,
  main: [
    publishedRegular('doubleLoop1'),
    publishedRegular('doubleLoop2'),
    publishedRegular('doubleLoop3'),
    publishedRegular('doubleLoop4'),
    publishedRegular('doubleLoop5'),
    publishedRegular('if1'),
    publishedRegular('if2'),
    publishedRegular('if3'),
    publishedRegular('if4'),
    publishedRegular('if5'),
  ],
  practice: {
    regular: [
      'practiceEasyV1Beginner1L4SingleChoiceV1',
      'practiceEasyV1Beginner1L4SingleChoiceV2',
      'practiceEasyV1Beginner1L4SingleChoiceV3',
      'practiceEasyV1Beginner1L4UpdatedChoiceV1',
      'practiceEasyV1Beginner1L4UpdatedChoiceV2',
      'practiceEasyV1Beginner1L4UpdatedChoiceV3',
      'practiceEasyV1Beginner1L4NestedTurnsV1',
      'practiceEasyV1Beginner1L4NestedTurnsV2',
      'practiceEasyV1Beginner1L4NestedTurnsV3',
    ],
  },
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
