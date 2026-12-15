'use client';

import { useLocalStorage } from '@willbooster/shared-lib-react';
import { useParams } from 'next/navigation';
import { useEffect } from 'react';

import type { LectureProblemSession } from '@/app/utils/problemSessions';
import { NextLinkWithoutPrefetch } from '@/components/atoms/NextLinkWithoutPrefetch';
import { ChallengeModeButton } from '@/components/challenge/ChallengeModeButton';
import { LecturePageContent, lectureProblemRows } from '@/components/course/LecturePageContent';
import { useAuthContextSelector } from '@/contexts/AuthContext';
import { Button } from '@/infrastructures/useClient/chakra';
import type { CourseId } from '@/problems/problemData';
import {
  courseIdToLectureIndexToProblemIds,
  courseIdToName,
  getLectureTitle,
  problemIdToName,
} from '@/problems/problemData';
import { getLectureStorageKey } from '@/utils/lectureStorage';

interface Props {
  learningPeriodStart?: string;
  lectureIndex: number;
  problemSessions: LectureProblemSession[];
}

export const Lecture: React.FC<Props> = (props) => {
  const params = useParams<{ courseId: CourseId; lectureId: string }>();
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
      lectureTitle={getLectureTitle(params.courseId, params.lectureId) ?? `第${props.lectureIndex + 1}回`}
      problems={lectureProblemRows(
        lectureProblemIds.map((problemId) => ({
          id: problemId,
          name: problemIdToName[problemId],
          href: `${encodeURIComponent(params.lectureId)}/problems/${encodeURIComponent(problemId)}`,
        })),
        props.problemSessions
      )}
      relearningLabel="二回目以降の学習中（成績評価の対象外・不正解による減点なし）"
    />
  );
};
