import { notFound } from 'next/navigation';

import type { PublicLectureLocation } from '@/problems/publicProblemPaths';
import { findPublicLecture, type PublicCourse, publicCourses, type PublicLecture } from '@/problems/publicProblems';

export interface PublicLectureParams {
  courseId: string;
  lectureId: string;
}

export function publicLectureParams(): PublicLectureParams[] {
  return publicCourses.flatMap(({ courseId, lectures }) => lectures.map(({ id }) => ({ courseId, lectureId: id })));
}

/** The shared header reads cookies, so these pages render on demand and must reject unknown URLs themselves. */
export function findPublicLectureOrNotFound({ courseId, lectureId }: PublicLectureParams): {
  course: PublicCourse;
  lecture: PublicLecture;
  location: PublicLectureLocation;
} {
  const { course, lecture } = findPublicLecture(courseId, lectureId) ?? notFound();
  return {
    course,
    lecture,
    location: {
      courseId: course.courseId,
      courseName: course.name,
      lectureId: lecture.id,
      lectureIndex: lecture.index,
    },
  };
}
