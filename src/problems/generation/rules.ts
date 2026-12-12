import type { CourseLanguage } from '../courses/manifest';
import type { GenerationRule } from './types';

export function supportsRule(language: CourseLanguage, { selector, context }: GenerationRule): boolean {
  if (selector === 'declarationKeyword')
    return language === 'javascript' && (context === undefined || context === 'reassignedVariable');
  if (context === undefined) return true;
  if (language !== 'javascript') return false;
  if (selector === 'comparisonOperator') return context === 'branchCondition' || context === 'loopCondition';
  return selector === 'logicalOperator' && context === 'branchCondition';
}
