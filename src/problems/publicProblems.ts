import { pythonChallengeBases } from './catalog/python/definitions';
import { pythonOrdinaryPrograms } from './catalog/python/regular';
import { pythonCourseIdToLectureIndexToProblemIds, pythonProblemIdToName } from './catalog/python/regularLectures';
import type { PythonCourseId } from './catalog/python/types';
import { courseIdToName } from './courses/definitions';

export interface PublicProblem {
  id: string;
  title: string;
  programTemplate: string;
}

export interface PublicLecture {
  /** The lecture's number, which its URL uses instead of the course's secret lecture IDs. */
  id: string;
  index: number;
  regularProblems: PublicProblem[];
  challengeProblems: PublicProblem[];
}

export interface PublicCourse {
  courseId: PythonCourseId;
  name: string;
  lectures: PublicLecture[];
}

/** The courses whose Python problems anyone can solve without signing in. */
export const publicCourses: PublicCourse[] = (['tuBeginner1', 'tuBeginner2'] as const).map((courseId) => ({
  courseId,
  name: courseIdToName[courseId],
  lectures: pythonCourseIdToLectureIndexToProblemIds[courseId].map((problemIds, index) => ({
    id: String(index + 1),
    index,
    regularProblems: problemIds.map((id) => ({
      id,
      title: pythonProblemIdToName[id],
      programTemplate: pythonOrdinaryPrograms[id],
    })),
    challengeProblems: pythonChallengeBases
      .filter((base) => base.courseId === courseId && base.lectureIndex === index)
      .map(({ id, title, python }) => ({ id, title, programTemplate: python })),
  })),
}));

export const publicProblems: PublicProblem[] = publicCourses.flatMap(({ lectures }) =>
  lectures.flatMap(({ regularProblems, challengeProblems }) => [...regularProblems, ...challengeProblems])
);

export function findPublicLecture(
  courseId: string,
  lectureId: string
): { course: PublicCourse; lecture: PublicLecture } | undefined {
  const course = publicCourses.find((candidate) => candidate.courseId === courseId);
  const lecture = course?.lectures.find(({ id }) => id === lectureId);
  return course && lecture && { course, lecture };
}
