import { defineLecture, mainItemsFor } from '../../../../courses/manifest';
import { problems } from './problems';

const { regular, fillInBlank, bugFix } = mainItemsFor(problems);
const basic = ['classTile', 'classOffset', 'classTwoRods'] as const;
const applied = ['classCounterPair', 'classTickets', 'classBox', 'classTopUp'] as const;
const advanced = ['classSale', 'classPool', 'classRelay'] as const;
const challenges = [...basic, ...applied, ...advanced];

export const classes = defineLecture({
  id: 'classes',
  title: 'クラスとインスタンス',
  problems,
  main: [
    regular('classPoint'),
    regular('classPosition'),
    regular('classCounters'),
    regular('classDistance'),
    regular('classNumbers'),
    fillInBlank('classCreate'),
    fillInBlank('classInitial'),
    fillInBlank('classRead'),
    fillInBlank('classDeposit'),
    fillInBlank('classCount'),
    bugFix('classShape'),
    bugFix('classIncrement', { seed: 'parent' }),
    bugFix('classLevels'),
    bugFix('classRemaining', { seed: 'parent' }),
    bugFix('classCombined', { seed: 'first' }),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
