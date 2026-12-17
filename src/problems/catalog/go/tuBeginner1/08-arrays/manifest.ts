// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'goChallengeI8ReverseArray',
  'goChallengeI8MutateBeforeRead',
  'goChallengeI8AdjacentComparison',
  'goChallengeI8FirstMatch',
  'goChallengeI8CopiedElement',
  'goChallengeI8CharacterCount',
  'goChallengeI8ReverseCharacters',
  'goChallengeI8StringEquality',
  'goChallengeI8WordLengths',
  'goChallengeI8DelimiterStop',
] as const;

export const arrays = defineLecture({
  id: 'arrays',
  title: 'スライスと文字列',
  problems,
  main: [
    publishedRegular('goArray1'),
    publishedRegular('goArray3'),
    publishedRegular('goArray4'),
    publishedRegular('goArray5'),
    publishedRegular('goString1'),
    publishedRegular('goString2'),
    publishedRegular('goString3'),
    publishedRegular('goString4'),
    publishedRegular('goString5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
