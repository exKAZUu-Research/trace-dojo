import type { CourseManifest } from './manifest';

export const legacyCourseNames = {
  tuBeginner1: '初級プログラミングⅠ',
  tuBeginner2: '初級プログラミングⅡ',
  test: '動作確認用',
} as const;

const declaredCourses = [] as const satisfies readonly CourseManifest[];

export type ManifestCourseId = (typeof declaredCourses)[number]['id'];
export const courseManifests: readonly CourseManifest[] = declaredCourses;
