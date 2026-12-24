// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'pythonChallengeII1TwoNames',
  'pythonChallengeII1ExchangeNames',
  'pythonChallengeII1PickedFromList',
  'pythonChallengeII1OverwrittenSlot',
  'pythonChallengeII1SwitchActive',
  'pythonChallengeII1WaitForRoom',
  'pythonChallengeII1SameTurtleTwice',
  'pythonChallengeII1LendToFunction',
  'pythonChallengeII1RememberFirst',
  'pythonChallengeII1LocalRebind',
] as const;

export const references = defineLecture({
  id: 'references',
  title: '参照',
  problems,
  main: [
    publishedRegular('pythonMultiObject1'),
    publishedRegular('pythonMultiObject2'),
    publishedRegular('pythonMultiObject3'),
    publishedRegular('pythonMultiObject4'),
    publishedRegular('pythonMultiObject5'),
    publishedRegular('pythonMultiObject6'),
    publishedRegular('pythonGarbageCollection1'),
    publishedRegular('pythonGarbageCollection2'),
    publishedRegular('pythonGarbageCollection3'),
    publishedRegular('pythonGarbageCollection4'),
    publishedRegular('pythonGarbageCollection5'),
    publishedRegular('pythonGarbageCollection6'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
