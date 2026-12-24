import { defineLecture, mainItemsFor } from '../../../../courses/manifest';
import { problems } from './problems';

const { regular, fillInBlank, bugFix } = mainItemsFor(problems);
const basic = ['inheritMark', 'inheritLabel', 'inheritBonus'] as const;
const applied = ['inheritScale', 'inheritRace', 'inheritDefaults', 'inheritScore'] as const;
const advanced = ['inheritPair', 'inheritChain', 'inheritShared'] as const;
const challenges = [...basic, ...applied, ...advanced];

export const inheritance = defineLecture({
  id: 'inheritance',
  title: '継承とプロトタイプ',
  problems,
  main: [
    regular('inheritMethod'),
    regular('inheritSetup'),
    regular('inheritOverride'),
    regular('inheritPolymorphism'),
    regular('inheritPrototype'),
    fillInBlank('inheritLink'),
    fillInBlank('inheritParent', { seed: 'start' }),
    fillInBlank('inheritStep'),
    fillInBlank('inheritChoice'),
    fillInBlank('inheritDefault'),
    bugFix('inheritMove', { seed: 'first' }),
    bugFix('inheritDimensions'),
    bugFix('inheritCalculation', { seed: 'parent' }),
    bugFix('inheritReading'),
    bugFix('inheritOwn', { seed: 'first' }),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
