// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { problems } from './problems';

const challenges: never[] = [];

export const jumps = defineLecture({
  id: 'jumps',
  title: '繰り返しの制御',
  problems,
  main: [],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
