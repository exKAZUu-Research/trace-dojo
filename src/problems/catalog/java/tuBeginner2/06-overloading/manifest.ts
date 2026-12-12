// code-gauge-allow-file duplicateLines -- Each lecture independently orders its main, practice and challenge problems so authors can change one teaching plan in isolation.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../publishedRegular';
import * as selectors from '../../selectors';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'challengeII6StoredDefault',
  'challengeII6BooleanAndNumber',
  'challengeII6OneAndTwoFields',
  'challengeII6ObjectOrDefault',
  'challengeII6TextAndCount',
  'challengeII6InheritedSignature',
  'challengeII6DelegatedOverride',
  'challengeII6ChosenSuperSignature',
  'challengeII6ArrayOrScalar',
  'challengeII6ArgumentOrder',
] as const;

export const overloading = defineLecture({
  problems,
  main: [
    publishedRegular('package1'),
    publishedRegular('package2'),
    publishedRegular('package3'),
    publishedRegular('overload1'),
    publishedRegular('overload2'),
    publishedRegular('overload3'),
    publishedRegular('overload4'),
    publishedRegular('overloadAndOverride1'),
    publishedRegular('overloadAndOverride2'),
    publishedRegular('overloadAndOverride3'),
  ],
  practice: {
    regular: [
      'practiceEasyV1Beginner2L6PackageValueV1',
      'practiceEasyV1Beginner2L6PackageValueV2',
      'practiceEasyV1Beginner2L6PackageValueV3',
      'practiceEasyV1Beginner2L6OverloadCallV1',
      'practiceEasyV1Beginner2L6OverloadCallV2',
      'practiceEasyV1Beginner2L6OverloadCallV3',
      'practiceEasyV1Beginner2L6OverloadDispatchV1',
      'practiceEasyV1Beginner2L6OverloadDispatchV2',
      'practiceEasyV1Beginner2L6OverloadDispatchV3',
    ],
  },
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
  selectors: selectors.modifiers,
});
