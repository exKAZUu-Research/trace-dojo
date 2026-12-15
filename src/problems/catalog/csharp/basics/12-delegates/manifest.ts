// code-gauge-allow-file duplicateLines -- Each chapter lists its own source keys in teaching order and chooses its challenge bank independently.
import { defineLecture, mainItemsFor } from '../../../../courses/manifest';
import { problems } from './problems';

const { regular, fillInBlank, bugFix } = mainItemsFor(problems);
const basic = ['bindDirection', 'bindDistance', 'callTransform'] as const;
const applied = ['walkAgain', 'adjustBoth', 'repeatSum', 'switchTurn'] as const;
const advanced = ['rememberMove', 'transformSequence', 'followTurns'] as const;
const challenges = [...basic, ...applied, ...advanced];

export const delegates = defineLecture({
  id: 'delegates',
  title: 'デリゲート',
  problems,
  main: [
    regular('bindTurn'),
    regular('rebindMove'),
    regular('walkArgument'),
    regular('transformValue'),
    regular('passTransform'),
    fillInBlank('turnBinding'),
    fillInBlank('switchWalk'),
    fillInBlank('returnMove'),
    fillInBlank('twoInputs'),
    fillInBlank('passTurn'),
    bugFix('moveBinding'),
    bugFix('walkChoice'),
    bugFix('signedOffset'),
    bugFix('calculateBoth'),
    bugFix('repeatMove'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
