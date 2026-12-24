// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'zigChallengeII8SelectedRowSum',
  'zigChallengeII8ColumnSum',
  'zigChallengeII8DiagonalComparison',
  'zigChallengeII8RewrittenCell',
  'zigChallengeII8CopiedRow',
  'zigChallengeII8LayerSelection',
  'zigChallengeII8CrossLayerSum',
] as const;

export const multidimensionalArrays = defineLecture({
  id: 'multidimensionalArrays',
  title: '多次元配列',
  problems,
  main: [
    publishedRegular('zigTwoDimensional1'),
    publishedRegular('zigTwoDimensional2'),
    publishedRegular('zigTwoDimensional3'),
    publishedRegular('zigTwoDimensional4'),
    publishedRegular('zigThreeDimensional1'),
    publishedRegular('zigThreeDimensional2'),
    publishedRegular('zigThreeDimensional3'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
