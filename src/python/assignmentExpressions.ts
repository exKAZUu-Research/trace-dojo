import type { Node } from '@willbooster/web-tree-sitter';

export const STARRED_TARGET_ERROR = '* を付けた代入先は、( ) や [ ] で囲んだ並びの中にしか書けません。';

export function augmentedTargetError(target: string): string {
  return `${target} には複合代入（+= など）を使えません。`;
}

export function recoveredAssignmentError(node: Node): { node: Node; message: string } | undefined {
  if (node.type === 'pattern_list') {
    if (node.firstNamedChild?.type === 'list_splat_pattern' && node.lastChild?.isMissing && node.lastChild.type === ',')
      return { node, message: STARRED_TARGET_ERROR };
    return undefined;
  }
  const operator = node.children.find((child) => /^(?:\*\*|\/\/|<<|>>|[-+*/%@&|^])=$/.test(child.type));
  if (!operator) return undefined;
  const target = augmentedTarget(node, operator);
  if (!target) return undefined;
  const text = target.text.slice(0, operator.startIndex - target.startIndex).trimEnd();
  return { node: target, message: augmentedTargetError(text) };
}

const INVALID_TARGETS = new Set(['tuple', 'list', 'list_splat_pattern', 'call']);

function augmentedTarget(error: Node, operator: Node): Node | undefined {
  const previous = error.previousSibling;
  let container = error;
  if (previous?.type === 'expression_statement' && previous.endPosition.row === operator.startPosition.row)
    container = previous;
  else {
    while (container.parent && ['call', 'subscript', 'binary_operator', 'attribute'].includes(container.parent.type))
      container = container.parent;
    if (container.parent?.type === 'expression_statement') container = container.parent;
  }
  if (
    container.type === 'expression_statement' &&
    container.children.some((child) => child.type === ',' && child.startIndex < operator.startIndex)
  )
    return container;
  let target = container.type === 'expression_statement' ? (container.firstNamedChild ?? container) : container;
  while (target.endIndex > operator.startIndex && target.firstNamedChild) target = target.firstNamedChild;
  return target.endIndex <= operator.startIndex && INVALID_TARGETS.has(target.type) ? target : undefined;
}

/**
 * Why CPython refuses an assignment expression (`name := value`) where it stands, or undefined where it allows one:
 * never within an annotation, and without parentheses only in the positions CPython's grammar names.
 */
export function assignmentExpressionError(node: Node): string | undefined {
  for (let ancestor = node.parent; ancestor; ancestor = ancestor.parent) {
    if (ancestor.type === 'type') return '型ヒントの中では := を使えません。';
  }
  return unparenthesizedAssignmentError(node);
}

export function unparenthesizedAssignmentError(node: Node): string | undefined {
  return isBareAllowed(node) ? undefined : ':= を使った式は、( ) で囲んでください。';
}

function isBareAllowed(node: Node): boolean {
  const parent = node.parent;
  if (!parent) return false;
  switch (parent.type) {
    case 'parenthesized_expression':
    case 'argument_list':
    case 'list':
    case 'set':
    case 'tuple':
    case 'match_statement': {
      return true;
    }
    case 'if_statement':
    case 'elif_clause':
    case 'while_statement': {
      return isField(parent, 'condition', node);
    }
    case 'subscript': {
      return isField(parent, 'subscript', node);
    }
    case 'list_comprehension':
    case 'set_comprehension':
    case 'generator_expression': {
      return isField(parent, 'body', node);
    }
    case 'if_clause': {
      // A case guard is an if_clause too; a comprehension's condition is not a position CPython allows.
      return parent.parent?.type === 'case_clause';
    }
    default: {
      return false;
    }
  }
}

function isField(parent: Node, name: string, node: Node): boolean {
  return parent.childrenForFieldName(name).some((child) => child.id === node.id);
}
