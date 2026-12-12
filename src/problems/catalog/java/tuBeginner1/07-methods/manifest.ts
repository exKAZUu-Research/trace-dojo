// code-gauge-allow-file duplicateLines -- Each lecture independently orders its main, practice and challenge problems so authors can change one teaching plan in isolation.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'challengeI7ValueSnapshot',
  'challengeI7ObjectMutation',
  'challengeI7ReturnedBudget',
  'challengeI7EarlyReturnGuard',
  'challengeI7ArgumentOrder',
  'challengeI7NestedComposition',
  'challengeI7ReturnSkipsSuffix',
  'challengeI7LocalShadow',
  'challengeI7PredicateAction',
  'challengeI7CarriedReturn',
] as const;

export const methods = defineLecture({
  problems,
  main: [
    publishedRegular('method1'),
    publishedRegular('method2'),
    publishedRegular('method3'),
    publishedRegular('method4'),
    publishedRegular('method5'),
    publishedRegular('return1'),
    publishedRegular('return2'),
    publishedRegular('return3'),
    publishedRegular('return4'),
    publishedRegular('return5'),
  ],
  practice: {
    regular: [
      'practiceEasyV1Beginner1L7LocalHelperV1',
      'practiceEasyV1Beginner1L7LocalHelperV2',
      'practiceEasyV1Beginner1L7LocalHelperV3',
      'practiceEasyV1Beginner1L7CoordinateParameterV1',
      'practiceEasyV1Beginner1L7CoordinateParameterV2',
      'practiceEasyV1Beginner1L7CoordinateParameterV3',
      'practiceEasyV1Beginner1L7SimpleReturnV1',
      'practiceEasyV1Beginner1L7SimpleReturnV2',
      'practiceEasyV1Beginner1L7SimpleReturnV3',
    ],
  },
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
