import type { ChallengeFormat, GenerationRules } from '../generation/types';
import type { CourseLanguage } from './manifest';
import { bindCourses } from './registeredCourses';
import { generationRulesFor, resolveCourses } from './resolveCourses';

const { coursesById, sourcesById } = resolveCourses(bindCourses({}));

export function getGenerationTemplate(
  sourceId: string,
  format: ChallengeFormat
): { programTemplate: string; language: CourseLanguage; selectors: GenerationRules } {
  const source = sourcesById.get(sourceId);
  if (!source) throw new Error(`Unknown source problem: ${sourceId}`);
  const language = coursesById.get(source.courseId)!.language;
  return { programTemplate: source.program, language, selectors: generationRulesFor(source, format, language) };
}
