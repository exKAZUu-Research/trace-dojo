// code-gauge-allow-file duplicateLines -- Each chapter lists its own source keys in teaching order and chooses its challenge bank independently.
import { defineLecture, mainItemsFor } from '../../../../courses/manifest';
import { problems } from './problems';

const { regular, fillInBlank, bugFix } = mainItemsFor(problems);
const basic = ['drawSegment', 'repeatOffset', 'localStep'] as const;
const applied = ['drawSides', 'chooseAmount', 'skipCheck', 'outerValue'] as const;
const advanced = ['chainCalls', 'combineResults', 'adjustPosition'] as const;
const challenges = [...basic, ...applied, ...advanced];

export const functions = defineLecture({
  id: 'functions',
  title: '関数',
  problems,
  main: [
    regular('drawCorner'),
    regular('passLengths'),
    regular('returnNumber'),
    regular('localValue'),
    regular('nestedCalls'),
    regular('checkEven'),
    fillInBlank('followCorner'),
    fillInBlank('passSteps'),
    fillInBlank('useResult'),
    fillInBlank('localDistance'),
    fillInBlank('checkSteps'),
    bugFix('orderLengths'),
    bugFix('returnDistance'),
    bugFix('localOffset'),
    bugFix('checkRange'),
    bugFix('returnPosition'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
