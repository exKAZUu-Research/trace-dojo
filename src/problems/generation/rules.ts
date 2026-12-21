import type { CourseLanguage } from '../courses/manifest';
import { contextualRules, type GenerationRule } from './types';

export function supportsRule(language: CourseLanguage, { selector, context }: GenerationRule): boolean {
  if (selector === 'type' || selector === 'typeArgument') return language === 'cpp' && context === undefined;
  if (context === undefined) return selector !== 'declarationKeyword' || language === 'javascript';
  if (!contextualRules.some((rule) => rule.selector === selector && rule.context === context)) return false;
  return language === 'javascript' || (language === 'cpp' && context === 'argumentList');
}
