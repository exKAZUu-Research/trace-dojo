import { SqlSource } from '@/components/molecules/SqlSource';
import type { SqlStepClause } from '@/problems/sql/steps/columns';
import type { SqlStepPlan } from '@/problems/sql/steps/plan';
import type { SqlSubmission } from '@/problems/sql/submission';
import type { SqlChoiceProblem } from '@/problems/sql/types';
import type { SqlTableContents } from '@/sql/execute';

import { ChoosingOperation } from './choosingOperations';
import { StepFrame } from './StepFrame';
import { useStepProgress } from './useStepProgress';

interface Props {
  problem: SqlChoiceProblem;
  plan: SqlStepPlan;
  initialTables: readonly SqlTableContents[];
  onSubmitted: (submission: SqlSubmission) => void;
}

/** The clauses whose steps end in the tables that SQL changed, rather than in the table that it returns. */
const CHANGING: ReadonlySet<SqlStepClause | undefined> = new Set(['set', 'delete', 'endTransaction']);

/** Step mode of a problem that shows the SQL: learners do to the table what each clause does. */
export const SqlStepChoosing: React.FC<Props> = ({ problem, plan, initialTables, onSubmitted }) => {
  const progress = useStepProgress(plan, onSubmitted);
  return (
    <StepFrame
      dialect={problem.dialect}
      instruction="choosing"
      plan={plan}
      progress={progress}
      solvedMessage={`正解です！すべてのステップが終わりました。最後の表が、${CHANGING.has(plan.steps.at(-1)?.clause) ? 'SQL を実行した後の表' : 'SQL の返す表'}です。`}
      sql={<SqlSource frame={plan.steps[progress.viewedIndex]} sql={problem.answer} />}
    >
      {progress.current && (
        <ChoosingOperation
          key={progress.currentIndex}
          initialTables={initialTables}
          plan={plan}
          step={progress.current}
          onSubmit={progress.submit}
        />
      )}
    </StepFrame>
  );
};
