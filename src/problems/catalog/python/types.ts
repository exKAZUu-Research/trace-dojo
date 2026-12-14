export type PythonCourseId = 'tuBeginner1' | 'tuBeginner2';

export interface PythonProblem {
  id: string;
  title: string;
  courseId: PythonCourseId;
  lectureIndex: number;
  python: string;
}
