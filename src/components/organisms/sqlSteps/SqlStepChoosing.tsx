import { useImmer } from 'use-immer';

import { SqlSource } from '@/components/molecules/SqlSource';
import { Heading } from '@/infrastructures/useClient/chakra';
import type { SqlChoice } from '@/problems/sql/run';
import { keptRows } from '@/problems/sql/steps/compare';
import type { SqlStepPlan } from '@/problems/sql/steps/plan';
import type { SqlChoiceProblem } from '@/problems/sql/types';
import type { SqlTableContents } from '@/sql/execute';

import { SqlChoices, UNANSWERED } from '../SqlChoices';
import { ChoosingOperation } from './choosingOperations';
import { StepFrame, StepTableView } from './StepFrame';
import { useStepProgress } from './useStepProgress';

interface Props {
  problem: SqlChoiceProblem;
  plan: SqlStepPlan;
  initialTables: readonly SqlTableContents[];
  choices: readonly SqlChoice[];
  onSolved?: () => void;
}

/**
 * Step mode of a problem that shows the SQL: learners do to the table what each clause does, then choose the table that
 * the SQL returns.
 */
export const SqlStepChoosing: React.FC<Props> = ({ problem, plan, initialTables, choices, onSolved }) => {
  const { steps } = plan;
  const progress = useStepProgress(steps.length + 1, onSolved);
  // Kept here because looking back at a finished step takes the choices off the page.
  const [choosing, setChoosing] = useImmer(UNANSWERED);
  const current = steps.at(progress.currentIndex);
  const lastTable = steps.at(-1)?.after;
  return (
    <StepFrame
      kind={problem.kind}
      plan={plan}
      progress={progress}
      sql={<SqlSource frame={steps.at(progress.viewedIndex)} sql={problem.answer} />}
    >
      {current ? (
        <ChoosingOperation
          key={current.clause}
          initialTables={initialTables}
          plan={plan}
          step={current}
          onSubmit={progress.submit}
        />
      ) : (
        <>
          <Heading as="h4" size="xs">
            ステップで作った表
          </Heading>
          {lastTable && <StepTableView table={{ ...lastTable, rows: keptRows(lastTable) }} />}
          <Heading as="h4" size="xs">
            選択肢
          </Heading>
          <SqlChoices
            choices={choices}
            setState={setChoosing}
            solvedMessage="正解です！すべてのステップが終わりました。"
            state={choosing}
            onSolved={() => progress.submit(undefined)}
          />
        </>
      )}
    </StepFrame>
  );
};
