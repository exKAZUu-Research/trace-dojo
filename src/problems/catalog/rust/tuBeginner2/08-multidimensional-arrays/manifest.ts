// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'rustChallengeII8SelectedRowSum',
  'rustChallengeII8ColumnSum',
  'rustChallengeII8DiagonalComparison',
  'rustChallengeII8MatrixDependency',
  'rustChallengeII8CopiedRow',
  'rustChallengeII8BorrowedRow',
  'rustChallengeII8LayerSelection',
  'rustChallengeII8RaggedVolume',
] as const;

export const multidimensionalArrays = defineLecture({
  id: 'multidimensionalArrays',
  title: '多次元配列',
  problems,
  main: [
    publishedRegular('rustTwoDimensionalArray1'),
    publishedRegular('rustTwoDimensionalArray2'),
    publishedRegular('rustTwoDimensionalArray3'),
    publishedRegular('rustTwoDimensionalArray5'),
    publishedRegular('rustTwoDimensionalArray6'),
    publishedRegular('rustThreeDimensionalArray1'),
    publishedRegular('rustThreeDimensionalArray3'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
