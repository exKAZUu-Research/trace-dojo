'use client';

import type { LectureProblemSession } from '@/app/utils/problemSessions';
import { ChallengeModeButton } from '@/components/challenge/ChallengeModeButton';
import { LecturePageContent, lectureProblemRows } from '@/components/course/LecturePageContent';
import { publicCoursePath, type PublicLectureLocation, publicLecturePath } from '@/problems/publicProblemPaths';

interface Props {
  location: PublicLectureLocation;
  problems: { id: string; title: string }[];
  problemSessions: LectureProblemSession[];
}

export const PublicLecturePageOnClient: React.FC<Props> = ({
  location: { courseId, courseName, lectureId, lectureIndex },
  problems,
  problemSessions,
}) => {
  const lecturePath = publicLecturePath(courseId, lectureId);
  return (
    <LecturePageContent
      courseHref={publicCoursePath(courseId)}
      courseName={courseName}
      footer={<ChallengeModeButton challengePath={`${lecturePath}/challenge`} />}
      lectureTitle={`第${lectureIndex + 1}回`}
      problems={lectureProblemRows(
        problems.map(({ id, title }) => ({ id, name: title, href: `${lecturePath}/problems/${id}` })),
        problemSessions
      )}
      relearningLabel="二回目以降の学習中"
    />
  );
};
