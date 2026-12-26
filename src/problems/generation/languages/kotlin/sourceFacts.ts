import type { Node } from '@willbooster/web-tree-sitter';

import { CALLABLE_REFERENCE, memberParts, NAVIGATION } from '../../../../kotlin/convertSupport';

/** Library classes that the course programs construct, which a call names like a class the program declares. */
const LIBRARY_CLASSES = [
  'Turtle',
  'IntArray',
  'Array',
  'Exception',
  'RuntimeException',
  'IllegalArgumentException',
  'IllegalStateException',
];
const SCOPES = new Set([
  'source_file',
  'function_declaration',
  'secondary_constructor',
  'anonymous_initializer',
  'getter',
  'setter',
  'class_body',
  'lambda_literal',
]);
const LOOPS = new Set(['for_statement', 'while_statement', 'do_while_statement']);
const KEYWORD_IDENTIFIERS = new Set(['true', 'false', 'null', 'it', 'field']);

export function meaningfulChildren(node: Node): Node[] {
  return node.namedChildren.filter((child): child is Node => !!child && !child.type.endsWith('comment'));
}

/** The classes a call can construct: the library classes the courses use and the classes the program declares. */
export function classNames(node: Node): string[] {
  let root = node;
  while (root.parent) root = root.parent;
  const names = new Set(LIBRARY_CLASSES);
  const stack = [root];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (['class_declaration', 'object_declaration'].includes(current.type)) {
      const name = current.childForFieldName('name')?.text ?? meaningfulChildren(current).find(isIdentifier)?.text;
      if (name) names.add(name);
    }
    for (const child of current.namedChildren) if (child) stack.push(child);
  }
  return [...names];
}

export function isConstruction(call: Node): boolean {
  const callee = calleeOf(call);
  return callee?.type === 'identifier' && classNames(call).includes(callee.text);
}

/** The callee of a call: the function's name, or the navigation that names a method on its receiver. */
export function calleeOf(call: Node): Node | undefined {
  return meaningfulChildren(call)[0];
}

/** Whether an identifier reads a variable, as opposed to naming a binding, a member, a type, or a callee. */
export function isVariableUse(node: Node): boolean {
  const parent = node.parent;
  if (!parent || KEYWORD_IDENTIFIERS.has(node.text)) return false;
  if (
    [
      'variable_declaration',
      'parameter',
      'class_parameter',
      'function_declaration',
      'class_declaration',
      'object_declaration',
      'user_type',
      'catch_block',
      'lambda_parameters',
      'import',
      'package_header',
      'qualified_identifier',
      'label',
    ].includes(parent.type)
  )
    return false;
  if (parent.type === CALLABLE_REFERENCE || parent.type === NAVIGATION)
    return memberParts(parent).receiver?.id === node.id;
  if (parent.type === 'call_expression') return calleeOf(parent)?.id !== node.id;
  // The middle operand of `0 until n` is the infix function's name.
  if (parent.type === 'infix_expression') return meaningfulChildren(parent)[1]?.id !== node.id;
  if (parent.type === 'value_argument') return !isArgumentName(node);
  return true;
}

/** Whether an identifier names the parameter of a named argument, as `steps` does in `move(steps = 2)`. */
function isArgumentName(node: Node): boolean {
  return node.nextSibling?.type === '=';
}

/**
 * The names a reference could be confused with: the parameters of its function and the locals and loop variables
 * declared before it there. A name out of scope at the reference only fails to compile, and generation drops it.
 */
export function visibleNames(node: Node): string[] {
  let scope = node.parent;
  while (scope && !SCOPES.has(scope.type)) scope = scope.parent;
  if (!scope) return [];
  const names = new Set([...parameterNames(scope), ...namesDeclaredBefore(scope, node.startIndex)]);
  names.delete(node.text);
  return [...names];
}

function parameterNames(scope: Node): string[] {
  const parameters = meaningfulChildren(scope).find((child) => child.type === 'function_value_parameters');
  return (parameters ? meaningfulChildren(parameters) : [])
    .filter((parameter) => parameter.type === 'parameter')
    .flatMap((parameter) => meaningfulChildren(parameter).filter(isIdentifier).slice(0, 1))
    .map((name) => name.text);
}

function namesDeclaredBefore(scope: Node, index: number): string[] {
  const names: string[] = [];
  const stack = meaningfulChildren(scope);
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current.startIndex >= index || SCOPES.has(current.type)) continue;
    if (current.type === 'variable_declaration') {
      const name = meaningfulChildren(current).find(isIdentifier);
      if (name) names.push(name.text);
    }
    stack.push(...meaningfulChildren(current));
  }
  return names;
}

/** Whether a `break` or `continue` sits in a loop of its own function, where it can be swapped for the other. */
export function isInLoop(node: Node): boolean {
  for (let scope = node.parent; scope; scope = scope.parent) {
    if (SCOPES.has(scope.type)) return false;
    if (LOOPS.has(scope.type)) return true;
  }
  return false;
}

function isIdentifier(node: Node): boolean {
  return node.type === 'identifier';
}
