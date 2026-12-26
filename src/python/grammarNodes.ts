import type { Node } from '@willbooster/web-tree-sitter';

export const ANNOTATION = 'type';
export const GROUPED_PATTERN = 'parenthesized_pattern';

export function innerNode(node: Node): Node {
  return node.namedChildren.find((child) => !child.isExtra)!;
}

export function keywordPattern(node: Node): { name: Node; value: Node } | undefined {
  if (node.type !== 'keyword_pattern') return undefined;
  return { name: node.childForFieldName('name')!, value: node.childForFieldName('value')! };
}
