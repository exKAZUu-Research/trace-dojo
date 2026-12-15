const PUBLIC_PYTHON_PATH = '/public-problems/python';
const PYTHON_SESSION_COURSE_PREFIX = 'python:';

/** A lecture of a Python course, as its pages link and label it. */
export interface PublicLectureLocation {
  courseId: string;
  courseName: string;
  lectureId: string;
  lectureIndex: number;
}

/** The problem sets listed under 「公開問題」 on the top page. */
export const publicProblemSets: { href: string; name: string }[] = [
  { href: PUBLIC_PYTHON_PATH, name: 'Pythonの問題集' },
];

export const publicCoursePath = (courseId: string): string => `${PUBLIC_PYTHON_PATH}/${courseId}`;

export const publicLecturePath = (courseId: string, lectureId: string): string =>
  `${publicCoursePath(courseId)}/lectures/${lectureId}`;

/** The header of a problem page of the lecture. */
export const publicProblemHeader = (
  { courseId, courseName, lectureId, lectureIndex }: PublicLectureLocation,
  title: string
): { courseHref: string; courseName: string; lectureHref: string; lectureTitle: string; title: string } => ({
  courseHref: publicCoursePath(courseId),
  courseName,
  lectureHref: publicLecturePath(courseId, lectureId),
  lectureTitle: `第${lectureIndex + 1}回`,
  title,
});

/**
 * The course ID under which the problem and exercise sessions of a Python course are stored, which keeps them apart
 * from the Java course of the same ID.
 */
export const pythonSessionCourseId = (courseId: string): string => `${PYTHON_SESSION_COURSE_PREFIX}${courseId}`;

/** The Python course whose sessions are stored under the course ID, if any. */
export const courseIdOfPythonSession = (sessionCourseId: string): string | undefined =>
  sessionCourseId.startsWith(PYTHON_SESSION_COURSE_PREFIX)
    ? sessionCourseId.slice(PYTHON_SESSION_COURSE_PREFIX.length)
    : undefined;
