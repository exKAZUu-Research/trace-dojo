// code-gauge-allow-file duplicateLines -- Each chapter lists its own source keys in teaching order and chooses its challenge bank independently.
import { defineLecture, mainItemsFor } from '../../../../courses/manifest';
import { problems } from './problems';

const { regular, fillInBlank, bugFix } = mainItemsFor(problems);
const basic = ['compareSteps', 'selectHeading', 'checkFlags'] as const;
const applied = ['compareBalance', 'chooseRange', 'followUpdate', 'negateChoice'] as const;
const advanced = ['nestedChoice', 'routeFlags', 'linkedBranches'] as const;
const challenges = [...basic, ...applied, ...advanced];

export const branches = defineLecture({
  id: 'branches',
  title: '条件分岐',
  problems,
  main: [
    regular('firstIf'),
    regular('choosePath'),
    regular('combineConditions'),
    regular('orderedChoices'),
    regular('shortCircuit'),
    fillInBlank('moveIf'),
    fillInBlank('chooseTurn'),
    fillInBlank('checkBoth'),
    fillInBlank('selectRoute'),
    fillInBlank('chooseFallback'),
    bugFix('checkLimit'),
    bugFix('chooseStep'),
    bugFix('checkEither'),
    bugFix('chooseDistance'),
    bugFix('choosePriority'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
