import type { Node } from '@willbooster/web-tree-sitter';

import type { Annotation, Argument } from './ast';
import { children, firstOfType, identifierName, named, namedOfType, rowOf } from './convertSupport';

/**
 * Reads an annotation or a bracketed group, applying the node's use-site target to each entry.
 *
 * @param convertArgument Converts an argument of the annotation as an argument of a call.
 */
export function convertAnnotationGroup(node: Node, convertArgument: (node: Node) => Argument): Annotation[] {
  const parts = named(node);
  const targetNode = parts.find((part) => part.type === 'use_site_target');
  const useSiteTarget = targetNode ? (children(targetNode)[0]?.type ?? targetNode.text.replace(/:$/, '')) : undefined;
  return parts
    .filter((part) => part !== targetNode)
    .map((part) => convertAnnotationEntry(part, useSiteTarget, convertArgument));
}

/** An annotation from what follows its `@` and use-site target: its class, with arguments when it has them. */
export function convertAnnotationEntry(
  target: Node,
  useSiteTarget: string | undefined,
  convertArgument: (node: Node) => Argument
): Annotation {
  const typeNode = target.type === 'constructor_invocation' ? named(target)[0] : target;
  const path = namedOfType(typeNode, 'identifier').map(identifierName);
  const name = path.at(-1) as string;
  const argumentsNode = firstOfType(target, 'value_arguments');
  const argumentNodes = argumentsNode ? namedOfType(argumentsNode, 'value_argument') : undefined;
  return {
    row: rowOf(target),
    name,
    path,
    useSiteTarget,
    args: argumentNodes?.map(convertArgument),
  };
}
