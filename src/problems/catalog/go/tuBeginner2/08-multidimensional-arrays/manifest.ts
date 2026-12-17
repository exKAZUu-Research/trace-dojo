import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'goChallengeII8SelectedRowSum',
  'goChallengeII8ColumnSum',
  'goChallengeII8DiagonalComparison',
  'goChallengeII8MatrixDependency',
  'goChallengeII8AliasedRow',
  'goChallengeII8LayerSelection',
  'goChallengeII8ReplaceNestedRow',
  'goChallengeII8RaggedVolume',
] as const;

export const multidimensionalArrays = defineLecture({
  id: 'multidimensionalArrays',
  title: '多次元スライス',
  problems,
  main: [
    publishedRegular('goTwoDimensionalArray1'),
    publishedRegular('goTwoDimensionalArray2'),
    publishedRegular('goTwoDimensionalArray3'),
    publishedRegular('goTwoDimensionalArray4'),
    publishedRegular('goTwoDimensionalArray5'),
    publishedRegular('goTwoDimensionalArray6'),
    publishedRegular('goThreeDimensionalArray1'),
    publishedRegular('goThreeDimensionalArray2'),
    publishedRegular('goThreeDimensionalArray3'),
  ],
  challenge: {
    regular: challenges,
    fillInBlank: challenges,
    bugFix: challenges,
  },
});
