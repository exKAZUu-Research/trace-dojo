// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'kotlinChallengeI8ReverseArray',
  'kotlinChallengeI8MutateBeforeRead',
  'kotlinChallengeI8AdjacentComparison',
  'kotlinChallengeI8FirstMatch',
  'kotlinChallengeI8CopiedElement',
  'kotlinChallengeI8CharacterCount',
  'kotlinChallengeI8ReverseCharacters',
  'kotlinChallengeI8StringEquality',
  'kotlinChallengeI8WordLengths',
  'kotlinChallengeI8DelimiterStop',
] as const;

export const arrays = defineLecture({
  id: 'arrays',
  title: '配列・リストと文字列',
  problems,
  main: [
    publishedRegular('kotlinArray1'),
    publishedRegular('kotlinArray3'),
    publishedRegular('kotlinArray4'),
    publishedRegular('kotlinArray5'),
    publishedRegular('kotlinString1'),
    publishedRegular('kotlinString2'),
    publishedRegular('kotlinString3'),
    publishedRegular('kotlinString4'),
    publishedRegular('kotlinString5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
