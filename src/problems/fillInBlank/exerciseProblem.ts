import type { TurtleTrace } from '@/problems/trace';

/** What a Java editing problem shows: the program to edit and the state in which the edited program must end. */
export interface JavaProblemPresentation {
  displayProgram: string;
  finalBoard: string;
  finalTurtles: TurtleTrace[];
}

export type ExerciseDisplay = JavaProblemPresentation & {
  problemFormat: 'fillInBlank' | 'bugFix';
  sessionId: number;
  problemId: string;
  completed: boolean;
};
