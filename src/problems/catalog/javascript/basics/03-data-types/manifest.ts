// code-gauge-allow-file duplicateLines -- Each chapter lists its own source keys in teaching order and chooses its challenge bank independently.
import { defineLecture, mainItemsFor } from '../../../../courses/manifest';
import { problems } from './problems';

const { regular, fillInBlank, bugFix } = mainItemsFor(problems);
const basic = ['decimalSum', 'doubleFraction', 'chooseWord'] as const;
const applied = ['decimalBalance', 'buildWord', 'chooseDigits', 'combineParts'] as const;
const advanced = ['compareAmounts', 'twoWords', 'measureLabel'] as const;
const challenges = [...basic, ...applied, ...advanced];

export const dataTypes = defineLecture({
  id: 'dataTypes',
  title: '基本データ型',
  problems,
  main: [
    regular('decimal'),
    regular('quotient'),
    regular('stringLength'),
    regular('joinStrings'),
    regular('addOrJoin'),
    fillInBlank('decimalTotal'),
    fillInBlank('splitAmount'),
    fillInBlank('measureWord'),
    fillInBlank('joinParts'),
    fillInBlank('readDigits'),
    bugFix('decimalDifference'),
    bugFix('halfAmount'),
    bugFix('copyWord'),
    bugFix('makeLabel'),
    bugFix('combineDigits'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
