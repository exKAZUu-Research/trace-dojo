// code-gauge-allow-file duplicateLines -- Each chapter lists its own source keys in teaching order and chooses its challenge bank independently.
import { defineLecture, mainItemsFor } from '../../../../courses/manifest';
import { problems } from './problems';

const { regular, fillInBlank, bugFix } = mainItemsFor(problems);
const basic = ['basicHill', 'basicStride', 'basicScale'] as const;
const applied = ['joinPaths', 'twoSteps', 'repeatHill', 'combineStride'] as const;
const advanced = ['stepArgument', 'scaleChain', 'pathSum'] as const;
const challenges = [...basic, ...applied, ...advanced];

export const inheritance = defineLecture({
  id: 'inheritance',
  title: '継承とインターフェース',
  problems,
  main: [
    regular('inheritMethod'),
    regular('overrideStride'),
    regular('basePath'),
    regular('abstractScale'),
    regular('interfaceStep'),
    fillInBlank('hillMethods'),
    fillInBlank('wideStep'),
    fillInBlank('extendedPath'),
    fillInBlank('chooseScale'),
    fillInBlank('chooseStepImplementation'),
    bugFix('hillRoute'),
    bugFix('walkStride'),
    bugFix('pathOverride'),
    bugFix('scaledSize'),
    bugFix('stepSequence'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
