// code-gauge-allow-file duplicateLines -- Each chapter lists its own source keys in teaching order and chooses its challenge bank independently.
import { defineLecture, mainItemsFor } from '../../../../courses/manifest';
import { problems } from './problems';

const { regular, fillInBlank, bugFix } = mainItemsFor(problems);
const basic = ['longLine', 'retrace', 'halfTurn'] as const;
const applied = ['backwardTurn', 'reverseCorner', 'offsetPath', 'retraceBranch'] as const;
const advanced = ['rectangle', 'crossing', 'twoPaths'] as const;
const challenges = [...basic, ...applied, ...advanced];

export const movement = defineLecture({
  id: 'movement',
  title: '逐次実行',
  problems,
  main: [
    regular('forward'),
    regular('backtrack'),
    regular('turn'),
    regular('zigzag'),
    regular('square'),
    fillInBlank('straight'),
    fillInBlank('return'),
    fillInBlank('faceSouth'),
    fillInBlank('stepRight'),
    fillInBlank('arch'),
    bugFix('advance'),
    bugFix('reverse'),
    bugFix('faceLeft'),
    bugFix('stepLeft'),
    bugFix('stairs'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
