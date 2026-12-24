import type { Node } from '@willbooster/web-tree-sitter';

import { meaningfulChildren } from './generation/syntaxRanges';

/** The constructs whose declarations a reference outside them cannot see. */
const ENCLOSING = new Set(['compound_statement', 'for_statement']);

/** The variables and parameters that a range of a program can see, those of the innermost scope last. */
export function visibleDeclarations(root: Node, start: number, end: number): Node[] {
  const isBefore = (node: Node): boolean => node.type === 'declaration' && node.endIndex <= start;
  const definition = descendants(root, 'function_definition').find(
    ({ startIndex, endIndex }) => startIndex <= start && end <= endIndex
  );
  return [
    ...meaningfulChildren(root).filter(isBefore),
    ...(definition ? functionDeclarations(definition, start, end) : []),
  ];
}

function functionDeclarations(definition: Node, start: number, end: number): Node[] {
  const declarator = declaratorChain(definition.childForFieldName('declarator')).find(isFunctionDeclarator);
  const declarations = parameterDeclarations(declarator);
  const stack = [definition.childForFieldName('body') ?? definition];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current.startIndex >= start) continue;
    const isEncloser = end <= current.endIndex;
    if (ENCLOSING.has(current.type) && !isEncloser) continue;
    if (current.type === 'declaration' && !isEncloser) declarations.push(current);
    for (const child of current.namedChildren.toReversed()) if (child) stack.push(child);
  }
  return declarations;
}

export function parameterDeclarations(functionDeclarator: Node | undefined): Node[] {
  const parameters = functionDeclarator?.childForFieldName('parameters');
  return parameters ? meaningfulChildren(parameters) : [];
}

export function isFunctionDeclarator(node: Node): boolean {
  return node.type.endsWith('function_declarator');
}

export function declaredName(declarator: Node | null): string | undefined {
  const innermost = declaratorChain(declarator).at(-1);
  return innermost && /^(?:type_|field_)?identifier$/.test(innermost.type) ? innermost.text : undefined;
}

/** A declarator and those nested in it, down to the name it declares, if any: a parameter may be unnamed. */
export function declaratorChain(declarator: Node | null): Node[] {
  const chain: Node[] = [];
  let current: Node | null | undefined = declarator;
  while (current) {
    chain.push(current);
    current =
      current.childForFieldName('declarator') ??
      (current.type.endsWith('parenthesized_declarator') ? meaningfulChildren(current)[0] : undefined);
  }
  return chain;
}

/** The nodes of a type in a tree, in source order. */
export function descendants(node: Node, type: string): Node[] {
  const found: Node[] = [];
  const stack = [node];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current.type === type) found.push(current);
    for (const child of current.namedChildren.toReversed()) if (child) stack.push(child);
  }
  return found;
}
