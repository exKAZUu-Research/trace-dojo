// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rustChallengeII1BorrowedName',
  'rustChallengeII1SwapHandles',
  'rustChallengeII1ActiveBorrow',
  'rustChallengeII1ReplaceSlot',
  'rustChallengeII1ReturnedTurtle',
  'rustChallengeII1LoopLocal',
  'rustChallengeII1MovedIntoVec',
  'rustChallengeII1BlockScope',
  'rustChallengeII1BlockedLane',
] as const;

export const references = defineLecture({
  id: 'references',
  title: '所有権と借用',
  problems,
  main: [
    publishedRegular('rustMultiObject1'),
    publishedRegular('rustMultiObject4'),
    publishedRegular('rustMultiObject5'),
    publishedRegular('rustMultiObject6'),
    publishedRegular('rustOwnershipMove'),
    publishedRegular('rustOwnershipDrop'),
    publishedRegular('rustOwnershipLocal'),
    publishedRegular('rustOwnershipArgument'),
    publishedRegular('rustGarbageCollection4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
