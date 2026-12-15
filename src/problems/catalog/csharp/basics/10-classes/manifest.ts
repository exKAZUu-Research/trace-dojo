// code-gauge-allow-file duplicateLines -- Each chapter lists its own source keys in teaching order and chooses its challenge bank independently.
import { defineLecture, mainItemsFor } from '../../../../courses/manifest';
import { problems } from './problems';

const { regular, fillInBlank, bugFix } = mainItemsFor(problems);
const basic = ['startPair', 'adjustKnob', 'readSpan'] as const;
const applied = ['meterMoves', 'axisPair', 'widthOrigin', 'separateSliders'] as const;
const advanced = ['ticketSequence', 'rangePair', 'linkedKnob'] as const;
const challenges = [...basic, ...applied, ...advanced];

export const classes = defineLecture({
  id: 'classes',
  title: 'クラスとプロパティ',
  problems,
  main: [
    regular('useCounter'),
    regular('initialPosition'),
    regular('privateMeter'),
    regular('levelProperty'),
    regular('ticketCount'),
    fillInBlank('addValue'),
    fillInBlank('offsetPosition'),
    fillInBlank('measureRoute'),
    fillInBlank('readLevel'),
    fillInBlank('readTicket'),
    bugFix('chooseAxis'),
    bugFix('setPosition'),
    bugFix('sliderStep'),
    bugFix('rangeWidth'),
    bugFix('shiftGauge'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
