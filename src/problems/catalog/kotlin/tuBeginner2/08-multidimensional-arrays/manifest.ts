// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'kotlinChallengeII8SelectedRowSum',
  'kotlinChallengeII8ColumnSum',
  'kotlinChallengeII8DiagonalComparison',
  'kotlinChallengeII8RaggedRows',
  'kotlinChallengeII8MatrixDependency',
  'kotlinChallengeII8AliasedRow',
  'kotlinChallengeII8LayerSelection',
  'kotlinChallengeII8CrossLayerSum',
  'kotlinChallengeII8ReplaceNestedRow',
  'kotlinChallengeII8RaggedVolume',
] as const;

export const multidimensionalArrays = defineLecture({
  id: 'multidimensionalArrays',
  title: '多次元配列',
  problems,
  main: [
    publishedRegular('kotlinTwoDimensionalArray1'),
    publishedRegular('kotlinTwoDimensionalArray2'),
    publishedRegular('kotlinTwoDimensionalArray3'),
    publishedRegular('kotlinTwoDimensionalArray4'),
    publishedRegular('kotlinTwoDimensionalArray5'),
    publishedRegular('kotlinTwoDimensionalArray6'),
    publishedRegular('kotlinThreeDimensionalArray1'),
    publishedRegular('kotlinThreeDimensionalArray3'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
