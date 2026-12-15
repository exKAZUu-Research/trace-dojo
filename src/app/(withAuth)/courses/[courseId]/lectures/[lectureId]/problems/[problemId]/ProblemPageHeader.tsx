'use client';

import type { ReactNode } from 'react';

import { ProblemPageHeader as SharedProblemPageHeader } from '@/components/problem/ProblemPageHeader';
import type { CourseId, ProblemId } from '@/problems/problemData';
import { courseIdToName, getLectureTitle, problemIdToName } from '@/problems/problemData';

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
    lectureTitle={getLectureTitle(courseId, lectureId) ?? ''}
    title={title ?? problemIdToName[problemId!]}
  />
);
