import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'goChallengeII1SharedHeading',
  'goChallengeII1SwapHandles',
  'goChallengeII1RowAlias',
  'goChallengeII1ReplaceSlot',
  'goChallengeII1DetachAlias',
  'goChallengeII1BlockedLane',
  'goChallengeII1RepeatedEntry',
  'goChallengeII1PassReference',
  'goChallengeII1KeepOriginal',
  'goChallengeII1ParameterRebind',
] as const;

export const references = defineLecture({
  id: 'references',
  title: 'ポインタ',
  problems,
  main: [
    publishedRegular('goMultiObject1'),
    publishedRegular('goMultiObject3'),
    publishedRegular('goMultiObject4'),
    publishedRegular('goMultiObject5'),
    publishedRegular('goMultiObject6'),
    publishedRegular('goGarbageCollection1'),
    publishedRegular('goGarbageCollection2'),
    publishedRegular('goGarbageCollection3'),
    publishedRegular('goGarbageCollection4'),
    publishedRegular('goGarbageCollection5'),
    publishedRegular('goGarbageCollection6'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
