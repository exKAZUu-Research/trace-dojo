// code-gauge-allow-file duplicateLines -- Each chapter lists its own source keys in teaching order and chooses its challenge bank independently.
import { defineLecture, mainItemsFor } from '../../../../courses/manifest';
import { problems } from './problems';

const { regular, fillInBlank, bugFix } = mainItemsFor(problems);
const challenges = ['longLine', 'retrace', 'halfTurn', 'backwardTurn', 'rectangle'] as const;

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
