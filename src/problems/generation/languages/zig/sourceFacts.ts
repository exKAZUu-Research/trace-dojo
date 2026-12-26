import type { Node } from '@willbooster/web-tree-sitter';

import { meaningfulChildren } from '../../syntaxRanges';

const BUILTIN_TYPES = ['Turtle'];
const SCOPES = new Set(['function_declaration', 'source_file']);

/** The types whose `init` constructs a value: the turtle type and the structs and unions the program declares. */
export function typeNames(node: Node): string[] {
  const names = new Set(BUILTIN_TYPES);
  walk(root(node), (current) => {
    const value = meaningfulChildren(current).at(-1);
    const name = declaredName(current);
    if (name && value && ['struct_declaration', 'union_declaration'].includes(value.type)) names.add(name);
  });
  return [...names];
}

export function isConstruction(call: Node): boolean {
  const callee = call.childForFieldName('function');
  if (callee?.type !== 'field_expression' || callee.childForFieldName('member')?.text !== 'init') return false;
  const type = callee.childForFieldName('object');
  return type?.type === 'identifier' && typeNames(call).includes(type.text);
}

export function callArguments(call: Node): Node[] {
  const args = meaningfulChildren(call).find((child) => child.type === 'arguments');
  return args ? meaningfulChildren(args) : [];
}

export function isBooleanLiteral(node: Node): boolean {
  return (node.text === 'true' || node.text === 'false') && isValueIdentifier(node);
}

export function isVariableUse(node: Node): boolean {
  return isValueIdentifier(node) && localNames(node).includes(node.text);
}

function isValueIdentifier(node: Node): boolean {
  if (node.type !== 'identifier' || node.text === '_' || isBinding(node)) return false;
  const parent = node.parent;
  return parent?.type !== 'field_expression' || parent.childForFieldName('member')?.id !== node.id;
}

/**
 * The names a reference could be confused with: the parameters, captures and declared locals of its own function,
 * declared before the reference so that a confusion never names a variable that does not exist yet.
 */
export function visibleNames(node: Node): string[] {
  const names = new Set(localNames(node));
  names.delete(node.text);
  return [...names];
}

/** Whether a `break` or `continue` sits in a loop of its own function, where it can be swapped for the other. */
export function isInLoop(node: Node): boolean {
  for (let scope = node.parent; scope; scope = scope.parent) {
    if (SCOPES.has(scope.type)) return false;
    if (['for_statement', 'while_statement'].includes(scope.type)) return true;
    if (scope.type === 'block' && scope.firstNamedChild?.type === 'block_label') return false;
  }
  return false;
}

/** The error names that `error{...}` sets and `error.Name` values mention, which a mistaken error could use. */
export function errorNames(node: Node): string[] {
  const names = new Set<string>();
  walk(root(node), (current) => {
    if (current.type === 'error_set_declaration' || current.type === 'error_type')
      for (const child of meaningfulChildren(current)) if (child.type === 'identifier') names.add(child.text);
  });
  return [...names];
}

function localNames(node: Node): string[] {
  let scope = node.parent;
  while (scope && !SCOPES.has(scope.type)) scope = scope.parent;
  if (scope?.type !== 'function_declaration') return [];
  const names = parameterNames(scope);
  walk(scope.childForFieldName('body') ?? scope, (current) => {
    if (current.startIndex < node.startIndex) names.push(...boundNames(current));
  });
  return names.filter((name) => name !== '_');
}

function parameterNames(fn: Node): string[] {
  const parameters = fn.childForFieldName('parameters');
  return (parameters ? meaningfulChildren(parameters) : [])
    .map((parameter) => parameter.childForFieldName('name')?.text)
    .filter((name): name is string => !!name && name !== 'self');
}

/** The names a declaration or a capture's `|...|` binds. */
function boundNames(node: Node): string[] {
  if (node.type === 'payload')
    return meaningfulChildren(node)
      .filter((child) => child.type === 'identifier')
      .map((child) => child.text);
  const name = declaredName(node);
  return name ? [name] : [];
}

/** The name a `const` or `var` declaration binds, as opposed to the target of an assignment statement. */
function declaredName(node: Node): string | undefined {
  if (node.type !== 'variable_declaration') return;
  const keyword = node.children.find((child) => child && !child.isNamed && ['const', 'var'].includes(child.type));
  if (!keyword) return;
  const name = meaningfulChildren(node).find((child) => child.type === 'identifier');
  return name?.text;
}

/** Whether an identifier names what a declaration, parameter, field, capture or label introduces. */
function isBinding(node: Node): boolean {
  const parent = node.parent;
  if (!parent) return true;
  if (parent.type === 'variable_declaration')
    return declaredName(parent) !== undefined && isFirstIdentifier(parent, node);
  if (['parameter', 'container_field', 'field_initializer', 'function_declaration'].includes(parent.type))
    return parent.childForFieldName('name')?.id === node.id;
  return ['payload', 'block_label', 'break_label', 'error_set_declaration', 'error_type', 'enum_literal'].includes(
    parent.type
  );
}

function isFirstIdentifier(parent: Node, node: Node): boolean {
  return meaningfulChildren(parent).find((child) => child.type === 'identifier')?.id === node.id;
}

function root(node: Node): Node {
  let current = node;
  while (current.parent) current = current.parent;
  return current;
}

function walk(start: Node, visit: (node: Node) => void): void {
  const stack = [start];
  while (stack.length > 0) {
    const current = stack.pop()!;
    visit(current);
    for (const child of current.namedChildren) if (child) stack.push(child);
  }
}
