// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'zigChallengeII4ConstructionTotal',
  'zigChallengeII4CommonBudget',
  'zigChallengeII4DefaultSnapshot',
  'zigChallengeII4ResetShared',
  'zigChallengeII4PairUtility',
  'zigChallengeII4LocalAndGlobal',
  'zigChallengeII4OffsetReturn',
  'zigChallengeII4IssuedNumber',
] as const;

export const staticMembers = defineLecture({
  id: 'staticMembers',
  title: 'コンテナの変数と関数',
  problems,
  main: [
    publishedRegular('zigStaticCall'),
    publishedRegular('zigStaticNested'),
    publishedRegular('zigStaticCount'),
    publishedRegular('zigSharedSpeed'),
    publishedRegular('zigSpeedUp'),
    publishedRegular('zigBasePlusShared'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
