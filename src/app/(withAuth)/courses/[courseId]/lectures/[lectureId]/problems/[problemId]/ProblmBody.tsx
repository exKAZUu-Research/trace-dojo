'use client';

import { useParams, useRouter } from 'next/navigation';
import type React from 'react';

import { RegularProblemBody } from '@/components/problem/RegularProblemBody';
import { useAuthContextSelector } from '@/contexts/AuthContext';
import { backendTrpcReact } from '@/infrastructures/trpcBackend/client';
import type { InstantiatedProblem } from '@/problems/instantiateTemplate';
import type { CourseId, ProblemId } from '@/problems/problemData';
import type { ProblemType } from '@/types';

import type { ProblemSession } from '../../../../../../../../../db/schema';

interface Props {
  problem: InstantiatedProblem;
  problemSession: ProblemSession;
  createSubmissionUpdatingProblemSession: (isCorrect: boolean, isCompleted: boolean) => Promise<void>;
  updateProblemSession: (problemType: string, traceItemIndex: number) => Promise<void>;
}

export const ProblemBody: React.FC<Props> = (props) => {
  const params = useParams<{ courseId: CourseId; lectureId: string; problemId: ProblemId }>();
  const isAdmin = useAuthContextSelector((c) => c.isAdmin);
  const router = useRouter();
  const { refetch: fetchIncorrectSubmissionsCount } = backendTrpcReact.countIncorrectSubmissions.useQuery(
    { sessionId: props.problemSession.id },
    { enabled: false }
  );

  return (
    <RegularProblemBody
      adminPreviousIndex={isAdmin}
      completionGuide="問題一覧ページに戻りますので、次の問題に挑戦してください。"
      countIncorrectSubmissions={async () => {
        const response = await fetchIncorrectSubmissionsCount();
        return response.data ?? 0;
      }}
      moveToStep={(traceItemIndex) => props.updateProblemSession('step', traceItemIndex)}
      problem={props.problem}
      problemType={props.problemSession.problemType as ProblemType}
      programmingLanguageId="java"
      recordSubmission={props.createSubmissionUpdatingProblemSession}
      traceItemIndex={props.problemSession.traceItemIndex}
      onCompletionClosed={() => {
        router.push(`/courses/${params.courseId}/lectures/${params.lectureId}`);
      }}
    />
  );
};
