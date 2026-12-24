// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'dartChallengeI8ReverseArray',
  'dartChallengeI8MutateBeforeRead',
  'dartChallengeI8AdjacentComparison',
  'dartChallengeI8FirstMatch',
  'dartChallengeI8CopiedElement',
  'dartChallengeI8CharacterCount',
  'dartChallengeI8WordLengths',
  'dartChallengeI8DelimiterStop',
] as const;

export const arrays = defineLecture({
  id: 'arrays',
  title: 'リストと文字列',
  problems,
  main: [
    publishedRegular('dartArray1'),
    publishedRegular('dartArray4'),
    publishedRegular('dartArray5'),
    publishedRegular('dartListAdd'),
    publishedRegular('dartString1'),
    publishedRegular('dartString3'),
    publishedRegular('dartString4'),
    publishedRegular('dartString5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
