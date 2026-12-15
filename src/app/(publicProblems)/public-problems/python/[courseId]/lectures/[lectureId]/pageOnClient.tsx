'use client';

import { ChallengeModeButton } from '@/components/challenge/ChallengeModeButton';
import { LecturePageContent } from '@/components/course/LecturePageContent';
import { publicCoursePath, publicLecturePath } from '@/problems/publicProblemPaths';
import { usePublicProgress } from '@/problems/publicProgress';

interface Props {
  courseId: string;
  courseName: string;
  lectureId: string;
  lectureIndex: number;
  problems: { id: string; title: string }[];
}

export const PublicLecturePageOnClient: React.FC<Props> = ({
  courseId,
  courseName,
  lectureId,
  lectureIndex,
  problems,
}) => {
  const progress = usePublicProgress();
  const lecturePath = publicLecturePath(courseId, lectureId);
  return (
    <LecturePageContent
      courseHref={publicCoursePath(courseId)}
      courseName={courseName}
      footer={<ChallengeModeButton challengePath={`${lecturePath}/challenge`} formats={['regular']} />}
      lectureIndex={lectureIndex}
      problems={problems.map(({ id, title }) => {
        const attempts = progress.problems[id] ?? [];
        const firstCompletedAt = attempts[0]?.completedAt;
        return {
          id,
          name: title,
          href: `${lecturePath}/problems/${id}`,
          isCompleted: attempts.some((attempt) => attempt.completedAt),
          isSuspended: attempts.some((attempt) => !attempt.completedAt),
          firstIncorrectCount: attempts[0]?.incorrectCount ?? 0,
          firstCompletedAt: firstCompletedAt ? new Date(firstCompletedAt) : undefined,
        };
      })}
      relearningLabel="二回目以降の学習中"
    />
  );
};
