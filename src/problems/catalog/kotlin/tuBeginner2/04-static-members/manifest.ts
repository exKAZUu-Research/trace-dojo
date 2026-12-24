// code-gauge-allow-file duplicateLines -- Each lecture lists its own problems in teaching order and its own challenge bank, as the Java lectures do.
import { defineLecture } from '../../../../courses/manifest';
import { problems } from './problems';

const challenges: never[] = [];

export const staticMembers = defineLecture({
  id: 'staticMembers',
  title: 'companion object',
  problems,
  main: [],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
