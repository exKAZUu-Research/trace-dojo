// code-gauge-allow-file duplicateLines -- Each chapter lists its own source keys in teaching order and chooses its challenge bank independently.
import { defineLecture, mainItemsFor } from '../../../../courses/manifest';
import { problems } from './problems';

const { regular, fillInBlank, bugFix } = mainItemsFor(problems);
const challenges = ['exchange', 'combine', 'product', 'brackets', 'double'] as const;

export const variables = defineLecture({
  id: 'variables',
  title: '変数と演算',
  problems,
  main: [
    regular('copy'),
    regular('sum'),
    regular('remainder'),
    regular('priority'),
    regular('update'),
    fillInBlank('remember'),
    fillInBlank('difference'),
    fillInBlank('share'),
    fillInBlank('group'),
    fillInBlank('increase'),
    bugFix('keep'),
    bugFix('offset'),
    bugFix('split'),
    bugFix('subtract'),
    bugFix('decrease'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
