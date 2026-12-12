import type { ChallengeFormat, GenerationRules, Selector } from '../../generation/types';

function bothFormats(first: Selector, ...rest: Selector[]): Record<ChallengeFormat, GenerationRules> {
  const rules: GenerationRules = [{ selector: first }, ...rest.map((selector) => ({ selector }))];
  return { fillInBlank: rules, bugFix: rules };
}

const basics = ['call', 'construction', 'literal', 'variableReference'] as const;
const variables = [
  ...basics,
  'variableDeclaration',
  'assignment',
  'arithmeticOperator',
  'assignmentOperator',
  'updateOperator',
] as const;
const loops = [...variables, 'for', 'while', 'comparisonOperator'] as const;
const branches = [...loops, 'if'] as const;
const selection = [...branches, 'switch'] as const;
const jumps = [...selection, 'break', 'continue', 'logicalOperator'] as const;
const methods = [...jumps, 'return'] as const;
const arrays = [...methods, 'array'] as const;
const objects = [...arrays, 'member'] as const;
const modifiers = [...objects, 'modifier'] as const;
const exceptions = [...modifiers, 'throw'] as const;

export const generation = {
  basics: bothFormats(...basics),
  variables: bothFormats(...variables),
  loops: bothFormats(...loops),
  branches: bothFormats(...branches),
  selection: bothFormats(...selection),
  jumps: bothFormats(...jumps),
  methods: bothFormats(...methods),
  arrays: bothFormats(...arrays),
  objects: bothFormats(...objects),
  modifiers: bothFormats(...modifiers),
  exceptions: bothFormats(...exceptions),
};
