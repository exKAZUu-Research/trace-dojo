// code-gauge-allow-file duplicateLines -- Each chapter lists its own source keys in teaching order and chooses its challenge bank independently.
import { defineLecture, mainItemsFor } from '../../../../courses/manifest';
import { problems } from './problems';

const { regular, fillInBlank, bugFix } = mainItemsFor(problems);
const basic = ['whileBack', 'repeatTurn', 'repeatStep'] as const;
const applied = ['turnOnEven', 'countedExit', 'alternateSkip', 'whileTurn'] as const;
const advanced = ['nestedTurns', 'linkedCounter', 'nestedSteps'] as const;
const challenges = [...basic, ...applied, ...advanced];

export const loops = defineLecture({
  id: 'loops',
  title: '繰り返し',
  problems,
  main: [
    regular('countWhile'),
    regular('countFor'),
    regular('turnInLoop'),
    regular('stopLoop'),
    regular('skipStep'),
    regular('nestedLoops'),
    fillInBlank('countDown'),
    fillInBlank('countTurns'),
    fillInBlank('turnAt'),
    fillInBlank('exitAt'),
    fillInBlank('skipTurn'),
    bugFix('repeatCorner'),
    bugFix('countBack'),
    bugFix('turnAfter'),
    bugFix('earlyExit'),
    bugFix('skipMove'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
