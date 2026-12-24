// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'zigChallengeI8ReverseArray',
  'zigChallengeI8MutateBeforeRead',
  'zigChallengeI8AdjacentComparison',
  'zigChallengeI8FirstMatch',
  'zigChallengeI8CopiedElement',
  'zigChallengeI8CharacterCount',
  'zigChallengeI8ReverseCharacters',
  'zigChallengeI8WordLengths',
  'zigChallengeI8DelimiterStop',
] as const;

export const arrays = defineLecture({
  id: 'arrays',
  title: '配列・スライスと文字列',
  problems,
  main: [
    publishedRegular('zigArray1'),
    publishedRegular('zigArray2'),
    publishedRegular('zigArray3'),
    publishedRegular('zigArray4'),
    publishedRegular('zigArray5'),
    publishedRegular('zigString1'),
    publishedRegular('zigString2'),
    publishedRegular('zigString3'),
    publishedRegular('zigString4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
