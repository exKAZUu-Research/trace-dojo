// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { publishedRegularFor } from '../../../java/publishedRegular';
import { problems } from './problems';

const publishedRegular = publishedRegularFor(problems);
const challenges = [
  'haskellChallengeII8RowSum',
  'haskellChallengeII8Column',
  'haskellChallengeII8Diagonal',
  'haskellChallengeII8SwappedRows',
  'haskellChallengeII8AcrossLayers',
] as const;

export const multidimensionalArrays = defineLecture({
  id: 'multidimensionalArrays',
  title: 'リストのリスト',
  problems,
  main: [
    publishedRegular('haskellGrid'),
    publishedRegular('haskellGridIndex'),
    publishedRegular('haskellGridRowLengths'),
    publishedRegular('haskellCubeLayer'),
    publishedRegular('haskellCubeSum'),
    publishedRegular('haskellCubeNested'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
