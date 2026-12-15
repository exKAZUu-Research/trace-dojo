// code-gauge-allow-file duplicateLines -- Each chapter lists its own source keys in teaching order and chooses its challenge bank independently.
import { defineLecture, mainItemsFor } from '../../../../courses/manifest';
import { problems } from './problems';

const { regular, fillInBlank, bugFix } = mainItemsFor(problems);
const basic = ['combine', 'scale', 'adjustY'] as const;
const applied = ['split', 'priority', 'savedValue', 'linkedUpdates'] as const;
const advanced = ['exchange', 'twoOffsets', 'stepSize'] as const;
const challenges = [...basic, ...applied, ...advanced];

export const variables = defineLecture({
  id: 'variables',
  title: '変数と演算',
  problems,
  main: [
    regular('copy'),
    regular('offset'),
    regular('divide'),
    regular('precedence'),
    regular('update'),
    regular('increment'),
    fillInBlank('remember'),
    fillInBlank('distance'),
    fillInBlank('leftover'),
    fillInBlank('adjust'),
    fillInBlank('singleStep'),
    bugFix('savedPosition'),
    bugFix('groupSize'),
    bugFix('grouped'),
    bugFix('reduce'),
    bugFix('nextPosition'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
