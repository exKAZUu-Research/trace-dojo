'use client';

import type { ReactNode } from 'react';

import { ProblemPageHeader as SharedProblemPageHeader } from '@/components/problem/ProblemPageHeader';
import type { CourseId, ProblemId } from '@/problems/problemData';
import { courseIdToLectureIds, courseIdToName, problemIdToName } from '@/problems/problemData';

type Props = {
  courseId: CourseId;
  lectureId: string;
  actions?: ReactNode;
} & ({ problemId: ProblemId; title?: never } | { title: string; problemId?: never });

export const ProblemPageHeader: React.FC<Props> = ({ courseId, lectureId, problemId, title, actions }) => (
  <SharedProblemPageHeader
    actions={actions}
    courseHref={`/courses/${courseId}`}
    courseName={courseIdToName[courseId]}
    lectureHref={`/courses/${courseId}/lectures/${lectureId}`}
    lectureIndex={courseIdToLectureIds[courseId].indexOf(lectureId)}
    title={title ?? problemIdToName[problemId!]}
  />
);
