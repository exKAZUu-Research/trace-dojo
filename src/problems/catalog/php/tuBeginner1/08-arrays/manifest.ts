import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'phpChallengeI8ReverseArray',
  'phpChallengeI8AdjacentComparison',
  'phpChallengeI8FirstMatch',
  'phpChallengeI8CopiedArray',
  'phpChallengeI8CharacterCount',
  'phpChallengeI8WordLengths',
  'phpChallengeI8DelimiterStop',
] as const;

export const arrays = defineLecture({
  id: 'arrays',
  title: '配列と文字列',
  problems,
  main: [
    publishedRegular('phpArray1'),
    publishedRegular('phpArray2'),
    publishedRegular('phpArray3'),
    publishedRegular('phpArray4'),
    publishedRegular('phpArray5'),
    publishedRegular('phpString1'),
    publishedRegular('phpString2'),
    publishedRegular('phpString3'),
    publishedRegular('phpString4'),
    publishedRegular('phpString5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
