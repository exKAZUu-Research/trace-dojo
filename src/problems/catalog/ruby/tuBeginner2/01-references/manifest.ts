// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rubyChallengeII1TwoNames',
  'rubyChallengeII1SwapNames',
  'rubyChallengeII1PickedFromArray',
  'rubyChallengeII1OverwrittenSlot',
  'rubyChallengeII1SwitchActive',
  'rubyChallengeII1WaitForRoom',
  'rubyChallengeII1SameTurtleTwice',
  'rubyChallengeII1LendToMethod',
  'rubyChallengeII1LocalRebind',
] as const;

export const references = defineLecture({
  id: 'references',
  title: '参照',
  problems,
  main: [
    publishedRegular('rubyMultiObject1'),
    publishedRegular('rubyMultiObject2'),
    publishedRegular('rubyMultiObject3'),
    publishedRegular('rubyMultiObject4'),
    publishedRegular('rubyMultiObject5'),
    publishedRegular('rubyGarbageCollection1'),
    publishedRegular('rubyGarbageCollection2'),
    publishedRegular('rubyGarbageCollection3'),
    publishedRegular('rubyGarbageCollection4'),
    publishedRegular('rubyGarbageCollection5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
