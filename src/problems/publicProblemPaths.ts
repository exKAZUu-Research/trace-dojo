export const publicCoursePath = (courseId: string): string => `/public-problems/python/${courseId}`;

export const publicLecturePath = (courseId: string, lectureId: string): string =>
  `${publicCoursePath(courseId)}/lectures/${lectureId}`;
