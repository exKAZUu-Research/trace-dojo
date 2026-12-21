import type { Node } from '@willbooster/web-tree-sitter';

import type { Candidate } from '../../types';

export function candidate(node: Node, replacements: readonly string[] = []): Candidate {
  return {
    start: node.startIndex,
    end: node.endIndex,
    replacements: replacements.filter((text) => text !== node.text),
  };
}

export function names(node: Node): string[] {
  const name = node.childForFieldName('name');
  return name ? [name.text] : [];
}

export function argumentPair(args: Node): Candidate | undefined {
  const [first, second] = args.namedChildren;
  if (args.namedChildCount !== 2 || !first || !second) return;
  return {
    start: first.startIndex,
    end: second.endIndex,
    replacements: [`${second.text}, ${first.text}`],
  };
}
