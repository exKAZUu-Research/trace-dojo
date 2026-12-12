import type { Selector } from '../../generation/types';

export const basics: Selector[] = ['call', 'construction', 'literal', 'variableReference'];
export const variables: Selector[] = [
  ...basics,
  'variableDeclaration',
  'assignment',
  'arithmeticOperator',
  'assignmentOperator',
  'updateOperator',
];
export const loops: Selector[] = [...variables, 'for', 'while', 'comparisonOperator'];
export const branches: Selector[] = [...loops, 'if'];
export const selection: Selector[] = [...branches, 'switch'];
export const jumps: Selector[] = [...selection, 'break', 'continue', 'logicalOperator'];
export const methods: Selector[] = [...jumps, 'return'];
export const arrays: Selector[] = [...methods, 'array'];
export const objects: Selector[] = [...arrays, 'member'];
export const modifiers: Selector[] = [...objects, 'modifier'];
export const exceptions: Selector[] = [...modifiers, 'throw'];
