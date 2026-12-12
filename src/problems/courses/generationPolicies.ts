import type { Selector } from '../generation/types';
import { bindCourses } from './registeredCourses';
import { resolveCourses } from './resolveCourses';

const { coursesById, sourcesById } = resolveCourses(bindCourses({}));

export function selectorsFor(courseId: string, lectureIndex: number): readonly Selector[] {
  return coursesById.get(courseId)?.lectures[lectureIndex]?.selectors ?? [];
}

export function getGenerationTemplate(sourceId: string): string | undefined {
  return sourcesById.get(sourceId)?.program;
}
