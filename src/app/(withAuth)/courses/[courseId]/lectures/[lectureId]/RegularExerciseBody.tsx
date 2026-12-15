'use client';

import {
  RegularExerciseBody as SharedRegularExerciseBody,
  type RegularExerciseSubmission,
} from '@/components/problem/RegularExerciseBody';
import { practiceIdToDefinition } from '@/problems/practice/definitions';
import type { CourseId, ProblemId } from '@/problems/problemData';
import type { RegularExerciseDisplay, RegularExerciseState } from '@/problems/regular/exerciseProblem';

import { ProblemPageHeader } from './problems/[problemId]/ProblemPageHeader';

export type ExerciseMode = 'challenge' | 'practice';
export interface RegularExerciseTransport {
  submit: (input: RegularExerciseSubmission & { courseId: string; lectureId: string }) => Promise<RegularExerciseState>;
  switchToStep: (input: { sessionId: number }) => Promise<RegularExerciseState>;
  next: (input: { sessionId: number; problemFormat: 'regular' }) => Promise<RegularExerciseDisplay>;
}
interface Props {
  mode: ExerciseMode;
  courseId: string;
  lectureId: string;
  display: RegularExerciseDisplay;
  transport: RegularExerciseTransport;
  back: (sessionId: number) => void | Promise<void>;
}

export const RegularExerciseBody: React.FC<Props> = ({ mode, courseId, lectureId, display, transport, back }) => (
  <SharedRegularExerciseBody
    key={`${mode}:${courseId}:${lectureId}:${display.sessionId}`}
    back={back}
    display={display}
    programmingLanguageId="java"
    transport={{ ...transport, submit: (input) => transport.submit({ ...input, courseId, lectureId }) }}
    renderHeader={(problemId, actions) => (
      <ProblemPageHeader
        courseId={courseId as CourseId}
        lectureId={lectureId}
        {...(mode === 'practice'
          ? { title: practiceIdToDefinition[problemId].title }
          : { problemId: problemId as ProblemId })}
        actions={actions}
      />
    )}
  />
);
