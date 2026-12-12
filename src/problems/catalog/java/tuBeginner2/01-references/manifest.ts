// code-gauge-allow-file duplicateLines -- Each lecture independently orders its main, practice and challenge problems so authors can change one teaching plan in isolation.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'challengeII1SharedHeading',
  'challengeII1SwapHandles',
  'challengeII1RowAlias',
  'challengeII1ReplaceSlot',
  'challengeII1DetachAlias',
  'challengeII1BlockedLane',
  'challengeII1RepeatedEntry',
  'challengeII1PassReference',
  'challengeII1KeepOriginal',
  'challengeII1ParameterRebind',
] as const;

export const references = defineLecture({
  problems,
  main: [
    publishedRegular('multiObject1'),
    publishedRegular('multiObject2'),
    publishedRegular('multiObject3'),
    publishedRegular('multiObject4'),
    publishedRegular('multiObject5'),
    publishedRegular('multiObject6'),
    publishedRegular('garbageCollection1'),
    publishedRegular('garbageCollection2'),
    publishedRegular('garbageCollection3'),
    publishedRegular('garbageCollection4'),
    publishedRegular('garbageCollection5'),
    publishedRegular('garbageCollection6'),
  ],
  practice: {
    regular: [
      'practiceEasyV1Beginner2L1IndependentTurnsV1',
      'practiceEasyV1Beginner2L1IndependentTurnsV2',
      'practiceEasyV1Beginner2L1IndependentTurnsV3',
      'practiceEasyV1Beginner2L1AliasTurnV1',
      'practiceEasyV1Beginner2L1AliasTurnV2',
      'practiceEasyV1Beginner2L1AliasTurnV3',
      'practiceEasyV1Beginner2L1ReferenceTargetV1',
      'practiceEasyV1Beginner2L1ReferenceTargetV2',
      'practiceEasyV1Beginner2L1ReferenceTargetV3',
    ],
  },
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
