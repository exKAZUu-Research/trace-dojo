import type { CourseLanguage } from '../courses/manifest';
import type { GenerationRule } from './types';

export function supportsRule(language: CourseLanguage, { selector, context }: GenerationRule): boolean {
  if (selector === 'declarationKeyword')
    return language === 'javascript' && (context === undefined || context === 'reassignedVariable');
  return context === undefined;
}
