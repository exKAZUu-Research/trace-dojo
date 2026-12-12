// code-gauge-allow-file duplicateLines -- Each lecture independently orders its main, practice and challenge problems so authors can change one teaching plan in isolation.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'challengeI8ReverseArray',
  'challengeI8MutateBeforeRead',
  'challengeI8AdjacentComparison',
  'challengeI8FirstMatch',
  'challengeI8CopiedElement',
  'challengeI8CharacterCount',
  'challengeI8ReverseCharacters',
  'challengeI8StringEquality',
  'challengeI8WordLengths',
  'challengeI8DelimiterStop',
] as const;

export const arrays = defineLecture({
  problems,
  main: [
    publishedRegular('array1'),
    publishedRegular('array2'),
    publishedRegular('array3'),
    publishedRegular('array4'),
    publishedRegular('array5'),
    publishedRegular('string1'),
    publishedRegular('string2'),
    publishedRegular('string3'),
    publishedRegular('string4'),
    publishedRegular('string5'),
  ],
  practice: {
    regular: [
      'practiceEasyV1Beginner1L8ReadCellV1',
      'practiceEasyV1Beginner1L8ReadCellV2',
      'practiceEasyV1Beginner1L8ReadCellV3',
      'practiceEasyV1Beginner1L8ReplaceCellV1',
      'practiceEasyV1Beginner1L8ReplaceCellV2',
      'practiceEasyV1Beginner1L8ReplaceCellV3',
      'practiceEasyV1Beginner1L8StringLengthV1',
      'practiceEasyV1Beginner1L8StringLengthV2',
      'practiceEasyV1Beginner1L8StringLengthV3',
    ],
  },
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
