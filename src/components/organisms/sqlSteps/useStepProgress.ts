import { useImmer } from 'use-immer';

import type { SqlGrade } from '@/problems/sql/run';
import type { SqlStep, SqlStepPlan } from '@/problems/sql/steps/plan';
import type { SqlSubmission } from '@/problems/sql/submission';

export interface StepProgress {
  /** The step that learners are on, `undefined` once they finished every step. */
  current: SqlStep | undefined;
  currentIndex: number;
  /** The step whose table is shown: the current one, or a finished one that learners look back at. */
  viewedIndex: number;
  /** Why the last submission of the current step was wrong. */
  mistake: string | undefined;
  view: (index: number) => void;
  /**
   * Takes the result of a submission: `undefined` for a correct one, or what was wrong, with the SQL that learners
   * assembled and how it failed, if they did.
   */
  submit: (mistake: string | undefined, details?: { answer?: string; verdict?: SqlGrade['verdict'] }) => void;
}

export function useStepProgress(
  { steps }: SqlStepPlan,
  onSubmitted: ((submission: SqlSubmission) => void) | undefined
): StepProgress {
  const [state, setState] = useImmer<{
    currentIndex: number;
    viewedIndex: number;
    mistake?: string;
  }>({
    currentIndex: 0,
    viewedIndex: 0,
  });
  return {
    ...state,
    mistake: state.mistake,
    current: steps[state.currentIndex],
    view: (index) =>
      setState((draft) => {
        draft.viewedIndex = index;
      }),
    submit: (mistake, { answer, verdict = mistake === undefined ? 'correct' : 'incorrect' } = {}) => {
      const { clause, part } = steps[state.currentIndex];
      onSubmitted?.({
        mode: 'step',
        stepIndex: state.currentIndex,
        stepClause: part ? `${part}.${clause}` : clause,
        answer,
        verdict,
        last: state.currentIndex === steps.length - 1,
      });
      if (mistake !== undefined) {
        setState((draft) => {
          draft.mistake = mistake;
        });
        return;
      }
      const next = state.currentIndex + 1;
      // The last step stays in view, as its table answers the problem.
      setState({ currentIndex: next, viewedIndex: Math.min(next, steps.length - 1) });
    },
  };
}
