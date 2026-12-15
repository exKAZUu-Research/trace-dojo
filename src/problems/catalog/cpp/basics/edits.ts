import type { ChallengeFormat, GenerationRules, Selector } from '../../../generation/types';

export function edits(blank: Selector, repair: Selector = blank): Record<ChallengeFormat, GenerationRules> {
  return {
    fillInBlank: [{ selector: blank }],
    bugFix: [{ selector: repair }],
  } as const;
}
