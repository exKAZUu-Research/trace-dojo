import type { Node } from '@willbooster/web-tree-sitter';

import type { Annotation, Argument, NamedTypeRef } from './ast';
import { children, firstOfType, named, namedOfType, rowOf } from './convertSupport';

export function convertAnnotationGroup(
  node: Node,
  convertEntry: (node: Node, target: string | undefined) => Annotation
): Annotation[] {
  const parts = named(node);
  const targetNode = parts.find((part) => part.type === 'use_site_target');
  const useSiteTarget = targetNode ? (children(targetNode)[0]?.type ?? targetNode.text.replace(/:$/, '')) : undefined;
  return parts.filter((part) => part !== targetNode).map((part) => convertEntry(part, useSiteTarget));
}

/** An annotation from what follows its `@` and use-site target: its class, with arguments when it has them. */
export function convertAnnotationEntry(
  target: Node,
  useSiteTarget: string | undefined,
  convertType: (node: Node) => NamedTypeRef,
  convertArgument: (node: Node) => Argument
): Annotation {
  const typeNode = target.type === 'constructor_invocation' ? named(target)[0] : target;
  const writtenType = convertType(typeNode);
  const path = writtenType.parts.map((part) => part.name);
  const name = path.at(-1) as string;
  const argumentsNode = firstOfType(target, 'value_arguments');
  const argumentNodes = argumentsNode ? namedOfType(argumentsNode, 'value_argument') : undefined;
  return {
    row: rowOf(target),
    name,
    path,
    writtenType,
    useSiteTarget,
    args: argumentNodes?.map(convertArgument),
  };
}
