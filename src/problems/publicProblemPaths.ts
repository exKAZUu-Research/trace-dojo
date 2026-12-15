const PUBLIC_PYTHON_PATH = '/public-problems/python';

/** The problem sets listed under 「公開問題」 on the top page and on `/public-problems`. */
export const publicProblemSets: { href: string; name: string }[] = [
  { href: PUBLIC_PYTHON_PATH, name: 'Pythonの問題集' },
];

export const publicCoursePath = (courseId: string): string => `${PUBLIC_PYTHON_PATH}/${courseId}`;

export const publicLecturePath = (courseId: string, lectureId: string): string =>
  `${publicCoursePath(courseId)}/lectures/${lectureId}`;
