// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'dartChallengeII8ColumnSum',
  'dartChallengeII8RaggedRows',
  'dartChallengeII8MatrixDependency',
  'dartChallengeII8AliasedRow',
  'dartChallengeII8LayerSelection',
  'dartChallengeII8ReplaceNestedRow',
  'dartChallengeII8RaggedVolume',
] as const;

export const multidimensionalArrays = defineLecture({
  id: 'multidimensional-arrays',
  title: '多次元リスト',
  problems,
  main: [
    publishedRegular('dartTwoDimensionalArray1'),
    publishedRegular('dartTwoDimensionalArray2'),
    publishedRegular('dartTwoDimensionalArray3'),
    publishedRegular('dartTwoDimensionalArray5'),
    publishedRegular('dartTwoDimensionalArray6'),
    publishedRegular('dartThreeDimensionalArray1'),
    publishedRegular('dartThreeDimensionalArray3'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
