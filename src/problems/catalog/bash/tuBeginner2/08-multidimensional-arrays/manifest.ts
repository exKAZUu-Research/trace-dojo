// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'bashChallengeII8SelectedRowSum',
  'bashChallengeII8ColumnSum',
  'bashChallengeII8DiagonalComparison',
  'bashChallengeII8MatrixDependency',
  'bashChallengeII8LayerSelection',
  'bashChallengeII8CrossLayerSum',
] as const;

export const multidimensionalArrays = defineLecture({
  id: 'multidimensionalArrays',
  title: '多次元の表',
  problems,
  main: [
    publishedRegular('bashTable1'),
    publishedRegular('bashTable2'),
    publishedRegular('bashTable3'),
    publishedRegular('bashTable4'),
    publishedRegular('bashCube1'),
    publishedRegular('bashCube2'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
