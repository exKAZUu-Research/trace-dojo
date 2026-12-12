import type { Selector } from '../generation/types';
import type { CourseLanguage } from './manifest';
import { bindCourses } from './registeredCourses';
import { resolveCourses } from './resolveCourses';

const { coursesById, sourcesById } = resolveCourses(bindCourses({}));

export function selectorsFor(courseId: string, lectureIndex: number): readonly Selector[] {
  return coursesById.get(courseId)?.lectures[lectureIndex]?.selectors ?? [];
}

export function getGenerationTemplate(
  sourceId: string
): { programTemplate: string; language: CourseLanguage } | undefined {
  const source = sourcesById.get(sourceId);
  if (!source) return;
  return { programTemplate: source.program, language: coursesById.get(source.courseId)!.language };
}
