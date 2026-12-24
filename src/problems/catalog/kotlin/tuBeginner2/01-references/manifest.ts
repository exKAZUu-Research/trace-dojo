// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'kotlinChallengeII1SharedHeading',
  'kotlinChallengeII1SwapHandles',
  'kotlinChallengeII1RowAlias',
  'kotlinChallengeII1ReplaceSlot',
  'kotlinChallengeII1DetachAlias',
  'kotlinChallengeII1BlockedLane',
  'kotlinChallengeII1RepeatedEntry',
  'kotlinChallengeII1PassReference',
  'kotlinChallengeII1KeepOriginal',
  'kotlinChallengeII1ParameterRebind',
] as const;

export const references = defineLecture({
  id: 'references',
  title: '参照',
  problems,
  main: [
    publishedRegular('kotlinMultiObject1'),
    publishedRegular('kotlinMultiObject2'),
    publishedRegular('kotlinMultiObject3'),
    publishedRegular('kotlinMultiObject4'),
    publishedRegular('kotlinMultiObject5'),
    publishedRegular('kotlinMultiObject6'),
    publishedRegular('kotlinGarbageCollection1'),
    publishedRegular('kotlinGarbageCollection2'),
    publishedRegular('kotlinGarbageCollection3'),
    publishedRegular('kotlinGarbageCollection4'),
    publishedRegular('kotlinGarbageCollection5'),
    publishedRegular('kotlinGarbageCollection6'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
