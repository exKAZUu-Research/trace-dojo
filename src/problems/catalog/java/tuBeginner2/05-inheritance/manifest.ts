// code-gauge-allow-file duplicateLines -- Each lecture independently orders its main, practice and challenge problems so authors can change one teaching plan in isolation.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../publishedRegular';
import * as selectors from '../../selectors';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'challengeII5ProtectedCounter',
  'challengeII5ReverseOrder',
  'challengeII5SuperSuffix',
  'challengeII5ConstructorTransform',
  'challengeII5TemplateDispatch',
  'challengeII5ReboundBase',
  'challengeII5ArrayDispatch',
  'challengeII5MixedHelpers',
  'challengeII5SuperChain',
  'challengeII5StateOverride',
] as const;

export const inheritance = defineLecture({
  problems,
  main: [
    publishedRegular('inheritance1'),
    publishedRegular('inheritance2'),
    publishedRegular('inheritance3'),
    publishedRegular('inheritance4'),
    publishedRegular('override1'),
    publishedRegular('override2'),
    publishedRegular('override3'),
    publishedRegular('polymorphism1'),
    publishedRegular('polymorphism2'),
    publishedRegular('polymorphism3'),
  ],
  practice: {
    regular: [
      'practiceEasyV1Beginner2L5InheritedMethodV1',
      'practiceEasyV1Beginner2L5InheritedMethodV2',
      'practiceEasyV1Beginner2L5InheritedMethodV3',
      'practiceEasyV1Beginner2L5OverrideMethodV1',
      'practiceEasyV1Beginner2L5OverrideMethodV2',
      'practiceEasyV1Beginner2L5OverrideMethodV3',
      'practiceEasyV1Beginner2L5BaseReferenceV1',
      'practiceEasyV1Beginner2L5BaseReferenceV2',
      'practiceEasyV1Beginner2L5BaseReferenceV3',
    ],
  },
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
  selectors: selectors.modifiers,
});
