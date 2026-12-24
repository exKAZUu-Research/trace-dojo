import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'phpChallengeII8SelectedRowSum',
  'phpChallengeII8ColumnSum',
  'phpChallengeII8Diagonal',
  'phpChallengeII8CopiedRow',
  'phpChallengeII8ReferencedRow',
  'phpChallengeII8CrossLayerSum',
  'phpChallengeII8ReplaceNestedRow',
  'phpChallengeII8RaggedVolume',
] as const;

export const multidimensionalArrays = defineLecture({
  id: 'multidimensionalArrays',
  title: '多次元配列',
  problems,
  main: [
    publishedRegular('phpTwoDimensionalArray1'),
    publishedRegular('phpTwoDimensionalArray2'),
    publishedRegular('phpTwoDimensionalArray3'),
    publishedRegular('phpTwoDimensionalArray4'),
    publishedRegular('phpThreeDimensionalArray1'),
    publishedRegular('phpThreeDimensionalArray2'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
