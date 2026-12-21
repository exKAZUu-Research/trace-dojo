import type { ChallengeFormat, GenerationRules, Selector } from '../../../generation/types';

const pairs = [{ selector: 'call', context: 'argumentList' }] as const;
export const argumentPairs = { fillInBlank: pairs, bugFix: pairs };

export function edits(blank: Selector, repair: Selector = blank): Record<ChallengeFormat, GenerationRules> {
  return {
    fillInBlank: [{ selector: blank }],
    bugFix: [{ selector: repair }],
  } as const;
}
