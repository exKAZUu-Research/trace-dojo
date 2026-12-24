import type { CourseId } from './courses/registeredCourses';

interface PublicProblemSet {
  id: string;
  title: string;
  courseIds: readonly CourseId[];
}

/** The problem sets that the top page lists under 「公開問題」, whose courses it leaves out of 「コース」. */
export const publicProblemSets: readonly PublicProblemSet[] = [
  { id: 'python', title: 'Pythonの問題集', courseIds: ['pythonTuBeginner1', 'pythonTuBeginner2'] },
  { id: 'rust', title: 'Rustの問題集', courseIds: ['rustTuBeginner1', 'rustTuBeginner2'] },
  { id: 'typescript', title: 'TypeScriptの問題集', courseIds: ['typescriptTuBeginner1', 'typescriptTuBeginner2'] },
  { id: 'kotlin', title: 'Kotlinの問題集', courseIds: ['kotlinTuBeginner1', 'kotlinTuBeginner2'] },
  { id: 'php', title: 'PHPの問題集', courseIds: ['phpTuBeginner1', 'phpTuBeginner2'] },
  { id: 'haskell', title: 'Haskellの問題集', courseIds: ['haskellTuBeginner1', 'haskellTuBeginner2'] },
  { id: 'bash', title: 'Bashの問題集', courseIds: ['bashTuBeginner1', 'bashTuBeginner2'] },
  { id: 'c', title: 'Cの問題集', courseIds: ['cTuBeginner1', 'cTuBeginner2'] },
  { id: 'ruby', title: 'Rubyの問題集', courseIds: ['rubyTuBeginner1', 'rubyTuBeginner2'] },
  { id: 'dart', title: 'Dartの問題集', courseIds: ['dartTuBeginner1', 'dartTuBeginner2'] },
  { id: 'zig', title: 'Zigの問題集', courseIds: ['zigTuBeginner1', 'zigTuBeginner2'] },
  { id: 'go', title: 'Goの問題集', courseIds: ['goTuBeginner1', 'goTuBeginner2'] },
];

export const publicProblemSetCourseIds: ReadonlySet<string> = new Set(
  publicProblemSets.flatMap(({ courseIds }) => courseIds)
);
