// code-gauge-allow-file duplicateLines -- Each chapter lists its own source keys in teaching order and chooses its challenge bank independently.
import { defineLecture, mainItemsFor } from '../../../../courses/manifest';
import { problems } from './problems';

const { regular, fillInBlank, bugFix } = mainItemsFor(problems);
const basic = ['lookupDistance', 'changeLength', 'setSize'] as const;
const applied = ['removeKey', 'findKey', 'sumLengths', 'uniqueSteps'] as const;
const advanced = ['combineMaps', 'countMoves', 'selectedKeys'] as const;
const challenges = [...basic, ...applied, ...advanced];

export const collections = defineLecture({
  id: 'collections',
  title: '辞書・集合',
  problems,
  main: [
    regular('readMap'),
    regular('editMap'),
    regular('checkKey'),
    regular('visitKeys'),
    regular('countKeys'),
    regular('useSet'),
    fillInBlank('readLength'),
    fillInBlank('updateMap'),
    fillInBlank('testKey'),
    fillInBlank('totalLength'),
    fillInBlank('buildSet'),
    bugFix('selectLength'),
    bugFix('deleteKey'),
    bugFix('chooseKey'),
    bugFix('sumDistances'),
    bugFix('editSet'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
