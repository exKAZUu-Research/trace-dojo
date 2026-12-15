'use client';

import { useParams } from 'next/navigation';

import { ProblemSessionPage } from '@/components/problem/ProblemSessionPage';
import type { CourseId, ProblemId } from '@/problems/problemData';
import { courseIdToLectureIds, courseIdToName, problemIdToName } from '@/problems/problemData';

import type { ProblemSession } from '../../../../../../../../../db/schema';

interface Props {
  initialProblemSession: ProblemSession;
  userId: string;
  /** The program the session's seed instantiates. */
  programTemplate: string;
}

export const ProblemPageOnClient: React.FC<Props> = ({ userId, ...props }) => {
  const params = useParams<{ courseId: CourseId; lectureId: string; problemId: ProblemId }>();
  return (
    <ProblemSessionPage
      key={JSON.stringify([
        userId,
        params.courseId,
        params.lectureId,
        params.problemId,
        props.initialProblemSession.id,
      ])}
      header={{
        courseHref: `/courses/${params.courseId}`,
        courseName: courseIdToName[params.courseId],
        lectureHref: `/courses/${params.courseId}/lectures/${params.lectureId}`,
        lectureIndex: courseIdToLectureIds[params.courseId].indexOf(params.lectureId),
        title: problemIdToName[params.problemId],
      }}
      programmingLanguageId="java"
      stepModeTooltip="減点になりますが、確実に問題を解けます。"
      {...props}
    />
  );
};
