// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'cChallengeI8ReverseArray',
  'cChallengeI8MutateBeforeRead',
  'cChallengeI8AdjacentComparison',
  'cChallengeI8FirstMatch',
  'cChallengeI8CopiedElement',
  'cChallengeI8CharacterCount',
  'cChallengeI8ReverseCharacters',
  'cChallengeI8StringEquality',
  'cChallengeI8WordLengths',
  'cChallengeI8DelimiterStop',
] as const;

export const arrays = defineLecture({
  id: 'arrays',
  title: '配列と文字列',
  problems,
  main: [
    publishedRegular('cArray1'),
    publishedRegular('cArray2'),
    publishedRegular('cArray3'),
    publishedRegular('cArray5'),
    publishedRegular('cString1'),
    publishedRegular('cString2'),
    publishedRegular('cString3'),
    publishedRegular('cString4'),
    publishedRegular('cString5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
