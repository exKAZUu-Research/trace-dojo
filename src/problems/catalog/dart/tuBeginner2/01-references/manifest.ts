// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'dartChallengeII1SharedHeading',
  'dartChallengeII1SwapHandles',
  'dartChallengeII1ReplaceSlot',
  'dartChallengeII1BlockedLane',
  'dartChallengeII1RepeatedEntry',
  'dartChallengeII1ParameterRebind',
  'dartChallengeII1KeepOriginal',
] as const;

export const references = defineLecture({
  id: 'references',
  title: '参照',
  problems,
  main: [
    publishedRegular('dartMultiObject1'),
    publishedRegular('dartMultiObject4'),
    publishedRegular('dartMultiObject5'),
    publishedRegular('dartMultiObject6'),
    publishedRegular('dartGarbageCollection1'),
    publishedRegular('dartGarbageCollection2'),
    publishedRegular('dartGarbageCollection3'),
    publishedRegular('dartGarbageCollection4'),
    publishedRegular('dartGarbageCollection5'),
    publishedRegular('dartGarbageCollectionLoop'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
