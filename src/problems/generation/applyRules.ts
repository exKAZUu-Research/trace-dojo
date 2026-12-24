import type { Node } from '@willbooster/web-tree-sitter';

export interface NodeRule<E> {
  nodeTypes: string[];
  collect: (node: Node, emit: E) => void;
}

/** DFS visits nested constructs even when their ancestors are disabled, but never the inside of an opaque node. */
export function applyRules<E>(
  root: Node,
  rules: readonly NodeRule<E>[],
  emit: E,
  isOpaque: (node: Node) => boolean
): void {
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop()!;
    for (const rule of rules) if (rule.nodeTypes.includes(node.type)) rule.collect(node, emit);
    if (isOpaque(node)) continue;
    for (const child of node.children.toReversed()) if (child) stack.push(child);
  }
}
