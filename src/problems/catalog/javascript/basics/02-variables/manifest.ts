import { defineLecture, mainItemsFor } from '../../../../courses/manifest';
import { problems } from './problems';

const { regular, fillInBlank, bugFix } = mainItemsFor(problems);
const basic = ['combine', 'product', 'double'] as const;
const applied = ['brackets', 'exchange', 'savedValue', 'linkedUpdates'] as const;
const advanced = ['pairedPositions', 'groupedUpdates', 'coordinateSwap'] as const;
const challenges = [...basic, ...applied, ...advanced];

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
    regular('incrementAndDecrement'),
    fillInBlank('remember'),
    fillInBlank('difference'),
    fillInBlank('share'),
    fillInBlank('group'),
    fillInBlank('increase'),
    fillInBlank('increment'),
    bugFix('keep'),
    bugFix('offset'),
    bugFix('split'),
    bugFix('subtract'),
    bugFix('decrease'),
    bugFix('decrement'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
