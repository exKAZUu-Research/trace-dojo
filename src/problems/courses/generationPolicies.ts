import type { ChallengeFormat, GenerationRules } from '../generation/types';
import { bindCourses } from './registeredCourses';
import { generationRulesFor, resolveCourses } from './resolveCourses';

const { sourcesById } = resolveCourses(bindCourses({}));

export function getGenerationTemplate(
  sourceId: string,
  format: ChallengeFormat
): { program: string; selectors: GenerationRules } {
  const source = sourcesById.get(sourceId);
  if (!source) throw new Error(`Unknown source problem: ${sourceId}`);
  return { program: source.program, selectors: generationRulesFor(source, format) };
}
