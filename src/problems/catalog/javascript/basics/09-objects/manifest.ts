import { defineLecture, mainItemsFor } from '../../../../courses/manifest';
import { problems } from './problems';

const { regular, fillInBlank, bugFix } = mainItemsFor(problems);
const basic = ['readSize', 'shiftPoint', 'changePosition'] as const;
const applied = ['sharedStep', 'movePair', 'beforeAndAfter', 'combinePoints'] as const;
const advanced = ['linkedPositions', 'drawPositions', 'moveTwice'] as const;
const challenges = [...basic, ...applied, ...advanced];

export const objects = defineLecture({
  id: 'objects',
  title: '複合データと参照',
  problems,
  main: [
    regular('readPoint'),
    regular('editPoint'),
    regular('copyPoint'),
    regular('sharePoint'),
    regular('passPoint'),
    fillInBlank('readPosition'),
    fillInBlank('updatePosition', { seed: 'write' }),
    fillInBlank('followFirst'),
    fillInBlank('followSecond'),
    fillInBlank('passPositions'),
    bugFix('chooseField'),
    bugFix('setField', { seed: 'write' }),
    bugFix('changeFirst'),
    bugFix('changeSecond'),
    bugFix('passPoints'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
