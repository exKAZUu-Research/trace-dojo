// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'typescriptChallengeII1TwoNames',
  'typescriptChallengeII1ExchangeNames',
  'typescriptChallengeII1PickedFromArray',
  'typescriptChallengeII1OverwrittenSlot',
  'typescriptChallengeII1SwitchActive',
  'typescriptChallengeII1WaitForRoom',
  'typescriptChallengeII1SameTurtleTwice',
  'typescriptChallengeII1LendToFunction',
  'typescriptChallengeII1RememberFirst',
  'typescriptChallengeII1LocalRebind',
] as const;

export const references = defineLecture({
  id: 'references',
  title: '参照',
  problems,
  main: [
    publishedRegular('typescriptMultiObject1'),
    publishedRegular('typescriptMultiObject2'),
    publishedRegular('typescriptMultiObject3'),
    publishedRegular('typescriptMultiObject4'),
    publishedRegular('typescriptMultiObject5'),
    publishedRegular('typescriptMultiObject6'),
    publishedRegular('typescriptGarbageCollection1'),
    publishedRegular('typescriptGarbageCollection2'),
    publishedRegular('typescriptGarbageCollection3'),
    publishedRegular('typescriptGarbageCollection4'),
    publishedRegular('typescriptGarbageCollection5'),
    publishedRegular('typescriptGarbageCollection6'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
