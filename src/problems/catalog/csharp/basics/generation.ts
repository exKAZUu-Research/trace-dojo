import type { GenerationRules, Selector } from '../../../generation/types';

const pairs = [{ selector: 'call', context: 'argumentList' }] as const;
export const argumentPairs = { fillInBlank: pairs, bugFix: pairs };

type Site = Exclude<Selector, 'declarationKeyword'>;
type Sites = Site | readonly [Site, ...Site[]];

export function generation(
  blank: Sites,
  repair: Sites = blank
): { fillInBlank: GenerationRules; bugFix: GenerationRules } {
  return { fillInBlank: rules(blank), bugFix: rules(repair) };
}

function rules(sites: Sites): GenerationRules {
  if (typeof sites === 'string') return [{ selector: sites }];
  const [first, ...rest] = sites;
  return [{ selector: first }, ...rest.map((selector) => ({ selector }))];
}
