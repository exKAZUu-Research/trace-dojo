import { pythonChallengeBases } from './catalog/python/definitions';
import { pythonOrdinaryPrograms } from './catalog/python/regular';
import { pythonCourseIdToLectureIndexToProblemIds, pythonProblemIdToName } from './catalog/python/regularLectures';
import type { PythonCourseId } from './catalog/python/types';
import { courseIdToName } from './courses/definitions';

export interface PublicProblem {
  id: string;
  title: string;
  courseId: PythonCourseId;
  lectureIndex: number;
  programTemplate: string;
}

export interface PublicLecture {
  regularProblems: PublicProblem[];
  challengeProblems: PublicProblem[];
}

/** The lectures of each course whose problems anyone can solve without signing in. */
export const publicCourses = (['tuBeginner1', 'tuBeginner2'] as const).map((courseId) => ({
  courseId,
  name: courseIdToName[courseId],
  lectures: pythonCourseIdToLectureIndexToProblemIds[courseId].map((problemIds, lectureIndex): PublicLecture => ({
    regularProblems: problemIds.map((id) => ({
      id,
      title: pythonProblemIdToName[id],
      courseId,
      lectureIndex,
      programTemplate: pythonOrdinaryPrograms[id],
    })),
    challengeProblems: pythonChallengeBases
      .filter((base) => base.courseId === courseId && base.lectureIndex === lectureIndex)
      .map(({ id, title, python }) => ({ id, title, courseId, lectureIndex, programTemplate: python })),
  })),
}));

export const publicProblems: PublicProblem[] = publicCourses.flatMap(({ lectures }) =>
  lectures.flatMap(({ regularProblems, challengeProblems }) => [...regularProblems, ...challengeProblems])
);
