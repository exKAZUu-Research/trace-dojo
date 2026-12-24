// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rustChallengeII4PairUtility',
  'rustChallengeII4OffsetReturn',
  'rustChallengeII4CommonBudget',
  'rustChallengeII4DefaultMode',
  'rustChallengeII4ResetToConst',
  'rustChallengeII4IssuedNumber',
  'rustChallengeII4MakeAndMove',
] as const;

export const staticMembers = defineLecture({
  id: 'staticMembers',
  title: '関連関数と関連定数',
  problems,
  main: [
    publishedRegular('rustStaticMethod1'),
    publishedRegular('rustStaticMethod4'),
    publishedRegular('rustNamedConstructors'),
    publishedRegular('rustConstSpeed'),
    publishedRegular('rustConstLimit'),
    publishedRegular('rustConstPerType'),
    publishedRegular('rustConstRoute'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
