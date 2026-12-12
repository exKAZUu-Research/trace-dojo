// code-gauge-allow-file duplicateLines -- Each lecture independently orders its main, practice and challenge problems so authors can change one teaching plan in isolation.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../publishedRegular';
import * as selectors from '../../selectors';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'challengeII4ConstructionTotal',
  'challengeII4CommonBudget',
  'challengeII4DefaultSnapshot',
  'challengeII4ResetShared',
  'challengeII4PairUtility',
  'challengeII4SharedMode',
  'challengeII4LocalAndGlobal',
  'challengeII4OffsetReturn',
  'challengeII4IssuedNumber',
  'challengeII4ReadTiming',
] as const;

export const staticMembers = defineLecture({
  problems,
  main: [
    publishedRegular('staticMethod1'),
    publishedRegular('staticMethod2'),
    publishedRegular('staticMethod3'),
    publishedRegular('staticMethod4'),
    publishedRegular('staticField1'),
    publishedRegular('staticField2'),
    publishedRegular('staticField3'),
    publishedRegular('staticField4'),
    publishedRegular('staticField5'),
    publishedRegular('staticField6'),
  ],
  practice: {
    regular: [
      'practiceEasyV1Beginner2L4StaticCallV1',
      'practiceEasyV1Beginner2L4StaticCallV2',
      'practiceEasyV1Beginner2L4StaticCallV3',
      'practiceEasyV1Beginner2L4StaticFieldV1',
      'practiceEasyV1Beginner2L4StaticFieldV2',
      'practiceEasyV1Beginner2L4StaticFieldV3',
      'practiceEasyV1Beginner2L4SharedFieldV1',
      'practiceEasyV1Beginner2L4SharedFieldV2',
      'practiceEasyV1Beginner2L4SharedFieldV3',
    ],
  },
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
  selectors: selectors.modifiers,
});
