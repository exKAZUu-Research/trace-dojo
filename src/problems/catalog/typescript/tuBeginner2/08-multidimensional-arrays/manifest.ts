// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'typescriptChallengeII8SelectedRowSum',
  'typescriptChallengeII8ColumnSum',
  'typescriptChallengeII8DiagonalComparison',
  'typescriptChallengeII8RaggedRows',
  'typescriptChallengeII8MatrixDependency',
  'typescriptChallengeII8AliasedRow',
  'typescriptChallengeII8LayerSelection',
  'typescriptChallengeII8CrossLayerSum',
  'typescriptChallengeII8ReplaceNestedRow',
  'typescriptChallengeII8RaggedVolume',
] as const;

export const multidimensionalArrays = defineLecture({
  id: 'multidimensionalArrays',
  title: '多次元配列',
  problems,
  main: [
    publishedRegular('typescriptTwoDimensionalArray1'),
    publishedRegular('typescriptTwoDimensionalArray2'),
    publishedRegular('typescriptTwoDimensionalArray3'),
    publishedRegular('typescriptTwoDimensionalArray4'),
    publishedRegular('typescriptTwoDimensionalArray5'),
    publishedRegular('typescriptTwoDimensionalArray6'),
    publishedRegular('typescriptThreeDimensionalArray1'),
    publishedRegular('typescriptThreeDimensionalArray2'),
    publishedRegular('typescriptThreeDimensionalArray3'),
    publishedRegular('typescriptThreeDimensionalArray4'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
