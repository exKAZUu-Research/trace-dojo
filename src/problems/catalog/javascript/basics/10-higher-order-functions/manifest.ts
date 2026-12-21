// code-gauge-allow-file duplicateLines -- Each chapter lists its own source keys in teaching order and chooses its challenge bank independently.
import { defineLecture, mainItemsFor } from '../../../../courses/manifest';
import { problems } from './problems';

const { regular, fillInBlank, bugFix } = mainItemsFor(problems);
const basic = ['changeStep', 'pairOfCalls', 'arrowOffset'] as const;
const applied = ['mapNumbers', 'selectNumbers', 'reduceFromOne', 'chainCallbacks'] as const;
const advanced = ['selectThenMap', 'mapThenSum', 'reduceSelected'] as const;
const challenges = [...basic, ...applied, ...advanced];

export const higherOrderFunctions = defineLecture({
  id: 'higherOrderFunctions',
  title: '高階関数',
  problems,
  main: [
    regular('functionValue'),
    regular('applyTwice'),
    regular('arrowValue'),
    regular('mapValues'),
    regular('filterValues'),
    regular('reduceValues'),
    fillInBlank('copyFunction'),
    fillInBlank('passFunction'),
    fillInBlank('mapLengths'),
    fillInBlank('selectOdds'),
    fillInBlank('reduceTotal'),
    bugFix('applyStep'),
    bugFix('repeatChange'),
    bugFix('transformValues'),
    bugFix('selectRange'),
    bugFix('reduceProduct'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
