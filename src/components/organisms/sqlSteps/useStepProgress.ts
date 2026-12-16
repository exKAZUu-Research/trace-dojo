import { useImmer } from 'use-immer';

export interface StepProgress {
  /** The step that learners are on, or the number of steps once they finished every step. */
  currentIndex: number;
  /** The step that is shown: the current one, or a finished one that learners look back at. */
  viewedIndex: number;
  /** Why the last submission of the current step was wrong. */
  mistake: string | undefined;
  view: (index: number) => void;
  /** Takes the result of a submission: `undefined` for a correct one, or what was wrong. */
  submit: (mistake: string | undefined) => void;
}

export function useStepProgress(stepCount: number, onSolved: (() => void) | undefined): StepProgress {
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
    view: (index) =>
      setState((draft) => {
        draft.viewedIndex = index;
      }),
    submit: (mistake) => {
      if (mistake !== undefined) {
        setState((draft) => {
          draft.mistake = mistake;
        });
        return;
      }
      const next = state.currentIndex + 1;
      // The last step stays in view, as it holds the answer to the problem.
      setState({ currentIndex: next, viewedIndex: Math.min(next, stepCount - 1) });
      if (next === stepCount) onSolved?.();
    },
  };
}
