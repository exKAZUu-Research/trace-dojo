// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'phpChallengeII1SharedHeading',
  'phpChallengeII1SwapHandles',
  'phpChallengeII1PickedFromArray',
  'phpChallengeII1SwitchActive',
  'phpChallengeII1RepeatedEntry',
  'phpChallengeII1LocalRebind',
  'phpChallengeII1LoopVariable',
  'phpChallengeII1ReturnedTurtle',
] as const;

export const references = defineLecture({
  id: 'references',
  title: '参照',
  problems,
  main: [
    publishedRegular('phpMultiObject1'),
    publishedRegular('phpMultiObject2'),
    publishedRegular('phpMultiObject3'),
    publishedRegular('phpMultiObject4'),
    publishedRegular('phpGarbageCollection1'),
    publishedRegular('phpGarbageCollection2'),
    publishedRegular('phpGarbageCollection3'),
    publishedRegular('phpGarbageCollection4'),
    publishedRegular('phpGarbageCollection5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
