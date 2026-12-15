import { defineLecture, mainItemsFor } from '../../../../courses/manifest';
import { problems } from './problems';

const { regular, fillInBlank, bugFix } = mainItemsFor(problems);
const basic = ['enclosedOffset', 'storedScale', 'counterPair'] as const;
const applied = ['sharedBalance', 'independentSteps', 'mapOffset', 'storedLimit'] as const;
const advanced = ['parallelCounters', 'numberedValues', 'twoBalances'] as const;
const challenges = [...basic, ...applied, ...advanced];

export const closures = defineLecture({
  id: 'closures',
  title: 'クロージャ',
  problems,
  main: [
    regular('innerFunction'),
    regular('returnFunction'),
    regular('keepOffsets'),
    regular('repeatCounter'),
    regular('separateCounters'),
    fillInBlank('innerValue'),
    fillInBlank('returnShift'),
    fillInBlank('keepScale', { seed: 'captured' }),
    fillInBlank('accumulateSteps'),
    fillInBlank('chooseCounter'),
    bugFix('innerCalculation'),
    bugFix('storedRate'),
    bugFix('chooseOffset'),
    bugFix('updateDistance'),
    bugFix('chooseCountdown'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
