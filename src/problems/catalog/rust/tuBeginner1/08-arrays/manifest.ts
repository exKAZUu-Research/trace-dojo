// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rustChallengeI8ReverseArray',
  'rustChallengeI8MutateBeforeRead',
  'rustChallengeI8AdjacentComparison',
  'rustChallengeI8FirstMatch',
  'rustChallengeI8CopiedElement',
  'rustChallengeI8CharacterCount',
  'rustChallengeI8ReverseCharacters',
  'rustChallengeI8WordLengths',
  'rustChallengeI8DelimiterStop',
] as const;

export const arrays = defineLecture({
  id: 'arrays',
  title: '配列・Vecと文字列',
  problems,
  main: [
    publishedRegular('rustArray1'),
    publishedRegular('rustArray4'),
    publishedRegular('rustVecPush'),
    publishedRegular('rustArray5'),
    publishedRegular('rustString1'),
    publishedRegular('rustString4'),
    publishedRegular('rustString5'),
    publishedRegular('rustStringPush'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
