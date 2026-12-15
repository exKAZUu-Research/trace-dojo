// code-gauge-allow-file duplicateLines -- Each chapter lists its own source keys in teaching order and chooses its challenge bank independently.
import { defineLecture, mainItemsFor } from '../../../../courses/manifest';
import { problems } from './problems';

const { regular, fillInBlank, bugFix } = mainItemsFor(problems);
const basic = ['readAxis', 'replaceAxis', 'trackAlias'] as const;
const applied = ['translateCopy', 'swapMarker', 'passOffset', 'passUpdate'] as const;
const advanced = ['combinePoints', 'sharedOffsets', 'savedAxis'] as const;
const challenges = [...basic, ...applied, ...advanced];

export const objects = defineLecture({
  id: 'objects',
  title: '複合データと参照',
  problems,
  main: [
    regular('pointFields'),
    regular('pointUpdate'),
    regular('valueCopy'),
    regular('sharedMarker'),
    regular('passPoint'),
    regular('passMarker'),
    fillInBlank('readPoint'),
    fillInBlank('offsetPoint'),
    fillInBlank('moveCopy'),
    fillInBlank('moveMarker'),
    fillInBlank('shiftPoint'),
    bugFix('swapFields'),
    bugFix('shiftMarker'),
    bugFix('copyOffset'),
    bugFix('markOffset'),
    bugFix('adjustMarker'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
