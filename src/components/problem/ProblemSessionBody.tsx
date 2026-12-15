'use client';

import { useRouter } from 'next/navigation';
import type React from 'react';

import { RegularProblemBody } from '@/components/problem/RegularProblemBody';
import { useAuthContextSelector } from '@/contexts/AuthContext';
import { backendTrpcReact } from '@/infrastructures/trpcBackend/client';
import type { BrowserReadyLanguage } from '@/interpreter/browserReadyInterpreters';
import type { InstantiatedProblem } from '@/problems/instantiateTemplate';
import type { ProblemType } from '@/types';

import type { ProblemSession } from '../../../db/schema';

interface Props {
  problem: InstantiatedProblem;
  problemSession: ProblemSession;
  programmingLanguageId: BrowserReadyLanguage;
  /** The page of the problem's lecture, to which the learner returns after solving it. */
  lectureHref: string;
  createSubmissionUpdatingProblemSession: (isCorrect: boolean, isCompleted: boolean) => Promise<void>;
  updateProblemSession: (problemType: string, traceItemIndex: number) => Promise<void>;
}

export const ProblemSessionBody: React.FC<Props> = (props) => {
  const isAdmin = useAuthContextSelector((c) => c.isAdmin);
  const router = useRouter();
  const { refetch: fetchIncorrectSubmissionsCount } = backendTrpcReact.countIncorrectSubmissions.useQuery(
    { sessionId: props.problemSession.id },
    { enabled: false }
  );

  return (
    <RegularProblemBody
      adminPreviousIndex={isAdmin}
      countIncorrectSubmissions={async () => {
        const response = await fetchIncorrectSubmissionsCount();
        return response.data ?? 0;
      }}
      moveToStep={(traceItemIndex) => props.updateProblemSession('step', traceItemIndex)}
      problem={props.problem}
      problemType={props.problemSession.problemType as ProblemType}
      programmingLanguageId={props.programmingLanguageId}
      recordSubmission={props.createSubmissionUpdatingProblemSession}
      traceItemIndex={props.problemSession.traceItemIndex}
      onCompletionClosed={() => {
        router.push(props.lectureHref);
      }}
    />
  );
};
