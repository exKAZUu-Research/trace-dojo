// code-gauge-allow-file duplicateLines -- Each lecture independently orders its main, practice and challenge problems so authors can change one teaching plan in isolation.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'challengeII2ConsumeMoves',
  'challengeII2OrientedStart',
  'challengeII2IndependentCounters',
  'challengeII2FieldParameter',
  'challengeII2StoredPartner',
  'challengeII2DelayedRequest',
  'challengeII2PairedFields',
  'challengeII2DerivedAllowance',
  'challengeII2ReplaceField',
  'challengeII2ComposedAction',
] as const;

export const classes = defineLecture({
  problems,
  main: [
    publishedRegular('makeClass1'),
    publishedRegular('makeClass2'),
    publishedRegular('makeClass3'),
    publishedRegular('makeClass4'),
    publishedRegular('makeClass5'),
    publishedRegular('makeClass6'),
    publishedRegular('constructor1'),
    publishedRegular('constructor2'),
    publishedRegular('constructor3'),
    publishedRegular('constructor4'),
  ],
  practice: {
    regular: [
      'practiceEasyV1Beginner2L2FieldReadV1',
      'practiceEasyV1Beginner2L2FieldReadV2',
      'practiceEasyV1Beginner2L2FieldReadV3',
      'practiceEasyV1Beginner2L2InstanceMethodV1',
      'practiceEasyV1Beginner2L2InstanceMethodV2',
      'practiceEasyV1Beginner2L2InstanceMethodV3',
      'practiceEasyV1Beginner2L2ConstructorFieldV1',
      'practiceEasyV1Beginner2L2ConstructorFieldV2',
      'practiceEasyV1Beginner2L2ConstructorFieldV3',
    ],
  },
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
