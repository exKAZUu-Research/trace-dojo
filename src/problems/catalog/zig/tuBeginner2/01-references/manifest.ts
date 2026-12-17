// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'zigChallengeII1SharedHeading',
  'zigChallengeII1SwapHandles',
  'zigChallengeII1RowAlias',
  'zigChallengeII1ReplaceSlot',
  'zigChallengeII1DetachAlias',
  'zigChallengeII1RepeatedEntry',
  'zigChallengeII1PassReference',
  'zigChallengeII1KeepOriginal',
] as const;

export const references = defineLecture({
  id: 'references',
  title: '同じ亀を指す値と片付け',
  problems,
  main: [
    publishedRegular('zigMultiTurtle1'),
    publishedRegular('zigMultiTurtle2'),
    publishedRegular('zigMultiTurtle3'),
    publishedRegular('zigMultiTurtle4'),
    publishedRegular('zigMultiTurtle5'),
    publishedRegular('zigCleanup1'),
    publishedRegular('zigCleanup2'),
    publishedRegular('zigCleanup3'),
    publishedRegular('zigCleanup4'),
    publishedRegular('zigCleanup5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
