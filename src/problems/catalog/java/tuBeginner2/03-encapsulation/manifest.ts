// code-gauge-allow-file duplicateLines -- Each lecture independently orders its main, practice and challenge problems so authors can change one teaching plan in isolation.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../publishedRegular';
import * as selectors from '../../selectors';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'challengeII3RejectRequest',
  'challengeII3SpendRequest',
  'challengeII3ToggleMode',
  'challengeII3ResetCounter',
  'challengeII3SavedGetter',
  'challengeII3TransferCredit',
  'challengeII3PairedUpdate',
  'challengeII3ThresholdPulse',
  'challengeII3BoundedChanges',
  'challengeII3ConsumeOldValue',
] as const;

export const encapsulation = defineLecture({
  problems,
  main: [
    publishedRegular('encapsulation'),
    publishedRegular('withoutEncapsulation'),
    publishedRegular('withEncapsulation'),
    publishedRegular('withoutEncapsulation2'),
    publishedRegular('withEncapsulation2'),
    publishedRegular('withEncapsulation3'),
    publishedRegular('withEncapsulation4'),
    publishedRegular('withEncapsulation5'),
    publishedRegular('withEncapsulation6'),
    publishedRegular('withEncapsulation7'),
  ],
  practice: {
    regular: [
      'practiceEasyV1Beginner2L3PublicFieldV1',
      'practiceEasyV1Beginner2L3PublicFieldV2',
      'practiceEasyV1Beginner2L3PublicFieldV3',
      'practiceEasyV1Beginner2L3AccessorV1',
      'practiceEasyV1Beginner2L3AccessorV2',
      'practiceEasyV1Beginner2L3AccessorV3',
      'practiceEasyV1Beginner2L3GuardedSetterV1',
      'practiceEasyV1Beginner2L3GuardedSetterV2',
      'practiceEasyV1Beginner2L3GuardedSetterV3',
    ],
  },
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
  selectors: selectors.modifiers,
});
