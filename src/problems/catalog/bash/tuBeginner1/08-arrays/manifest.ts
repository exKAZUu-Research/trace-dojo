// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'bashChallengeI8ReverseArray',
  'bashChallengeI8AdjacentComparison',
  'bashChallengeI8FirstMatch',
  'bashChallengeI8CopiedElement',
  'bashChallengeI8CharacterCount',
  'bashChallengeI8ReverseCharacters',
  'bashChallengeI8StringEquality',
  'bashChallengeI8DelimiterStop',
] as const;

export const arrays = defineLecture({
  id: 'arrays',
  title: '配列と文字列',
  problems,
  main: [
    publishedRegular('bashArray1'),
    publishedRegular('bashArray2'),
    publishedRegular('bashArray3'),
    publishedRegular('bashArray4'),
    publishedRegular('bashArray5'),
    publishedRegular('bashString1'),
    publishedRegular('bashString2'),
    publishedRegular('bashString3'),
    publishedRegular('bashString4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
