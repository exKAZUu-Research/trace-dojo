// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { problems } from './problems';

const challenges: never[] = [];

export const multidimensionalArrays = defineLecture({
  id: 'multidimensionalArrays',
  title: '多次元配列',
  problems,
  main: [],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
