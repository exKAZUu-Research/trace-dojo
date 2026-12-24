import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'cChallengeII1SharedHeading',
  'cChallengeII1SwapHandles',
  'cChallengeII1ReplaceSlot',
  'cChallengeII1DetachAlias',
  'cChallengeII1RepeatedEntry',
  'cChallengeII1KeepOriginal',
  'cChallengeII1ParameterRebind',
  'cChallengeII1PointerTarget',
] as const;

export const references = defineLecture({
  id: 'references',
  title: 'ポインタ',
  problems,
  main: [
    publishedRegular('cMultiObject1'),
    publishedRegular('cPointerAlias'),
    publishedRegular('cPointerToInt'),
    publishedRegular('cMultiObject4'),
    publishedRegular('cMultiObject5'),
    publishedRegular('cMultiObject6'),
    publishedRegular('cGarbageCollection1'),
    publishedRegular('cGarbageCollection2'),
    publishedRegular('cFreeTurtle'),
    publishedRegular('cGarbageCollection4'),
    publishedRegular('cGarbageCollection5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
