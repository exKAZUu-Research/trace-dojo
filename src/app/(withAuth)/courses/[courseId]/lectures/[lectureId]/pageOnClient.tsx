'use client';

import { useLocalStorage } from '@willbooster/shared-lib-react';
import { useParams } from 'next/navigation';
import { useEffect, useMemo } from 'react';

import { NextLinkWithoutPrefetch } from '@/components/atoms/NextLinkWithoutPrefetch';
import { ChallengeModeButton } from '@/components/challenge/ChallengeModeButton';
import { LecturePageContent } from '@/components/course/LecturePageContent';
import { useAuthContextSelector } from '@/contexts/AuthContext';
import { Button } from '@/infrastructures/useClient/chakra';
import type { CourseId } from '@/problems/problemData';
import { courseIdToLectureIndexToProblemIds, courseIdToName, problemIdToName } from '@/problems/problemData';
import { getLectureStorageKey } from '@/utils/lectureStorage';

import type { ProblemSession, ProblemSubmission } from '../../../../../../../db/schema';

interface Props {
  learningPeriodStart?: string;
  lectureIndex: number;
  problemSessions: (Pick<ProblemSession, 'problemId' | 'completedAt'> & {
    submissions: Pick<ProblemSubmission, 'isCorrect'>[];
  })[];
}

export const Lecture: React.FC<Props> = (props) => {
  const params = useParams<{ courseId: CourseId; lectureId: string }>();
  const completedProblemIdSet = useMemo(
    () => new Set(props.problemSessions.filter((s) => s.completedAt).map((s) => s.problemId)),
    [props.problemSessions]
  );

  const lectureProblemIds = courseIdToLectureIndexToProblemIds[params.courseId][props.lectureIndex];

  const currentUserId = useAuthContextSelector((c) => c.currentUserId);
  const [, setIsOpened] = useLocalStorage(
    getLectureStorageKey(params.courseId, props.lectureIndex, currentUserId, props.learningPeriodStart),
    false
  );
  useEffect(() => {
    setIsOpened(true);
  }, [setIsOpened]);

  return (
    <LecturePageContent
      courseHref={`/courses/${params.courseId}`}
      courseName={courseIdToName[params.courseId]}
      footer={
        <ChallengeModeButton
          challengePath={`/courses/${params.courseId}/lectures/${params.lectureId}/challenge`}
          note="チャレンジモードの取り組みは成績に反映されません。"
        />
      }
      header={
        <Button
          alignSelf="start"
          as={NextLinkWithoutPrefetch}
          colorScheme="brand"
          href={`/courses/${params.courseId}/lectures/${params.lectureId}/practice`}
        >
          練習する（成績に影響しません）
        </Button>
      }
      lectureIndex={props.lectureIndex}
      problems={lectureProblemIds.map((problemId) => {
        const firstSession = props.problemSessions.find((s) => s.problemId === problemId);
        return {
          id: problemId,
          name: problemIdToName[problemId],
          href: `${params.lectureId}/problems/${problemId}`,
          isCompleted: completedProblemIdSet.has(problemId),
          isSuspended: props.problemSessions.some((s) => s.problemId === problemId && !s.completedAt),
          firstIncorrectCount: firstSession?.submissions.filter((a) => !a.isCorrect).length ?? 0,
          firstCompletedAt: firstSession?.completedAt ?? undefined,
        };
      })}
      relearningLabel="二回目以降の学習中（成績評価の対象外・不正解による減点なし）"
    />
  );
};
