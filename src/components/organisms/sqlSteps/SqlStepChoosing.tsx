import { SqlSource } from '@/components/molecules/SqlSource';
import { modificationKindOf } from '@/problems/sql/steps/modification';
import type { SqlStepPlan } from '@/problems/sql/steps/plan';
import type { SqlChoiceProblem } from '@/problems/sql/types';
import type { SqlTableContents } from '@/sql/execute';

import { ChoosingOperation } from './choosingOperations';
import { StepFrame } from './StepFrame';
import { useStepProgress } from './useStepProgress';

interface Props {
  problem: SqlChoiceProblem;
  plan: SqlStepPlan;
  initialTables: readonly SqlTableContents[];
  onSolved?: () => void;
}

/** Step mode of a problem that shows the SQL: learners do to the table what each clause does. */
export const SqlStepChoosing: React.FC<Props> = ({ problem, plan, initialTables, onSolved }) => {
  const progress = useStepProgress(plan, onSolved);
  return (
    <StepFrame
      instruction="choosing"
      plan={plan}
      progress={progress}
      solvedMessage={`正解です！すべてのステップが終わりました。最後の表が、${modificationKindOf(plan.steps) ? 'SQL を実行した後の表' : 'SQL の返す表'}です。`}
      sql={<SqlSource frame={plan.steps[progress.viewedIndex]} sql={problem.answer} />}
    >
      {progress.current && (
        <ChoosingOperation
          key={progress.current.clause}
          initialTables={initialTables}
          plan={plan}
          step={progress.current}
          onSubmit={progress.submit}
        />
      )}
    </StepFrame>
  );
};
