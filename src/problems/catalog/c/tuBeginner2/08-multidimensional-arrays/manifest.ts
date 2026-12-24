// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'cChallengeII8SelectedRowSum',
  'cChallengeII8ColumnSum',
  'cChallengeII8DiagonalComparison',
  'cChallengeII8OmittedElements',
  'cChallengeII8MatrixDependency',
  'cChallengeII8AliasedRow',
  'cChallengeII8LayerSelection',
  'cChallengeII8CrossLayerSum',
] as const;

export const multidimensionalArrays = defineLecture({
  id: 'multidimensionalArrays',
  title: '多次元配列',
  problems,
  main: [
    publishedRegular('cTwoDimensionalArray1'),
    publishedRegular('cTwoDimensionalArray3'),
    publishedRegular('cTwoDimensionalArray5'),
    publishedRegular('cTwoDimensionalArray6'),
    publishedRegular('cTwoDimensionalArray7'),
    publishedRegular('cThreeDimensionalArray1'),
    publishedRegular('cThreeDimensionalArray3'),
    publishedRegular('cThreeDimensionalArray5'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
