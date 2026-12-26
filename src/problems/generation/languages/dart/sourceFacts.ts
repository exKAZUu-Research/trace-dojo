import type { Node } from '@willbooster/web-tree-sitter';

import { meaningfulChildren } from '../../syntaxRanges';

const FUNCTIONS = new Set(['function_declaration', 'method_declaration', 'function_expression']);
/** The parents whose identifier child declares, assigns or matches a name instead of reading a variable. */
const NAMING_PARENTS = new Set(['catch_clause', 'constructor_param', 'label', 'super_formal_parameter']);
/** The constructs whose declarations a reference outside them cannot see. */
const ENCLOSING = new Set([
  'block',
  'for_statement',
  'switch_statement_case',
  'switch_statement_default',
  'function_expression',
]);

function rootOf(node: Node): Node {
  let root = node;
  while (root.parent) root = root.parent;
  return root;
}

function descendants(node: Node, ...types: string[]): Node[] {
  const found: Node[] = [];
  const stack = [node];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (types.includes(current.type)) found.push(current);
    for (const child of current.namedChildren) if (child) stack.push(child);
  }
  return found;
}

function nameOf(node: Node): string {
  return node
    .childrenForFieldName('name')
    .map((part) => part.text)
    .join('');
}

function classes(node: Node): Node[] {
  return descendants(rootOf(node), 'class_declaration');
}

function isException(declaration: Node): boolean {
  return declaration.childForFieldName('interfaces')?.text.includes('Exception') === true;
}

/**
 * The constructors a call could confuse with the one it runs, named ones as `MyTurtle.fast`.
 * A `throw` chooses among the exceptions, and any other expression among the rest.
 */
export function constructorNames(node: Node): string[] {
  let expression: Node | null = node;
  while (expression && expression.type !== 'throw_expression' && !expression.type.endsWith('statement'))
    expression = expression.parent;
  const throws = expression?.type === 'throw_expression';
  const declarations = classes(node).filter((declaration) => isException(declaration) === throws);
  return [
    ...new Set([
      throws ? 'Exception' : 'Turtle',
      ...declarations.map((declaration) => nameOf(declaration)),
      ...declarations.flatMap((declaration) =>
        descendants(declaration, 'constructor_signature').map((signature) => nameOf(signature))
      ),
    ]),
  ];
}

/** The names of the methods and functions the program declares, which a call could confuse. */
export function declaredCallables(node: Node): string[] {
  return [...new Set(descendants(rootOf(node), 'function_signature').map((signature) => nameOf(signature)))].filter(
    (name) => name !== 'main'
  );
}

/** Whether a call runs a constructor. Dart writes no `new`, so the name tells: a class, or a class's named constructor. */
export function isConstruction(node: Node): boolean {
  const callee = node.childForFieldName('function');
  if (callee?.type === 'identifier') return /^_?[A-Z]/.test(callee.text);
  return (
    callee?.type === 'member_expression' &&
    descendants(rootOf(node), 'constructor_signature').some((signature) => nameOf(signature) === callee.text)
  );
}

/** Whether an identifier reads a variable, as opposed to declaring or assigning one, or naming a function or class. */
export function isVariableUse(node: Node): boolean {
  const parent = node.parent;
  if (
    !parent ||
    node.text === '_' ||
    parent.type.endsWith('_pattern') ||
    (['postfix_expression', 'unary_expression'].includes(parent.type) &&
      parent.namedChildren.some((child) => child.type === 'increment_operator')) ||
    ([
      'switch_expression_case',
      'switch_statement_case',
      'if_case_clause',
      'pattern_assignment',
      'pattern_variable_declaration',
    ].includes(parent.type) &&
      meaningfulChildren(parent)[0]?.id === node.id) ||
    (parent.type === 'assignment_expression' && isField(parent, 'left', node)) ||
    (NAMING_PARENTS.has(parent.type) && !isField(parent, 'object', node) && !isField(parent, 'index', node))
  )
    return false;
  if (['name', 'property', 'function', 'alias'].some((field) => isField(parent, field, node))) return false;
  return !isField(parent, 'object', node) || !namesNamespace(node);
}

function isField(parent: Node, field: string, node: Node): boolean {
  return parent.childrenForFieldName(field).some((child) => child.id === node.id);
}

/** Whether the name before a `.` is a class, as in `Settings.speed`, or the alias of an import, as in `math.max`. */
function namesNamespace(node: Node): boolean {
  return (
    classes(node).some((declaration) => nameOf(declaration) === node.text) ||
    descendants(rootOf(node), 'library_import').some(
      (specification) => specification.childForFieldName('alias')?.text === node.text
    )
  );
}

/**
 * The variables a reference could be confused with: the parameters of its function and the names declared in it
 * before the reference, the fields of its class and of the classes it extends, and the top-level variables.
 */
export function visibleNames(node: Node): string[] {
  const names = new Set([...topLevelVariables(node), ...fieldNames(enclosingClass(node))]);
  for (let scope = node.parent; scope; scope = scope.parent) {
    const isFunction = FUNCTIONS.has(scope.type);
    if (isFunction || scope.type === 'declaration') for (const name of parameterNames(scope)) names.add(name);
    if (isFunction) for (const name of namesDeclaredBefore(scope, node)) names.add(name);
  }
  names.delete(node.text);
  return [...names];
}

function topLevelVariables(node: Node): string[] {
  return meaningfulChildren(rootOf(node))
    .filter((child) => child.type === 'top_level_variable_declaration')
    .flatMap((declaration) => descendants(declaration, 'initialized_identifier'))
    .map((declaration) => nameOf(declaration));
}

function enclosingClass(node: Node): Node | undefined {
  for (let scope = node.parent; scope; scope = scope.parent) if (scope.type === 'class_declaration') return scope;
  return undefined;
}

function fieldNames(declaration: Node | undefined): string[] {
  if (!declaration) return [];
  const parentName = declaration.childForFieldName('superclass')?.childForFieldName('type')?.text;
  return [
    ...descendants(declaration, 'initialized_identifier').map((field) => nameOf(field)),
    ...fieldNames(classes(declaration).find((candidate) => nameOf(candidate) === parentName)),
  ];
}

function parameterNames(scope: Node): string[] {
  const signature = scope.childForFieldName('signature') ?? scope;
  return descendants(signature, 'formal_parameter').map(
    (parameter) => parameter.childForFieldName('name')?.text ?? parameter.text.split('.').at(-1)!
  );
}

/** The names that the function's own declarations bind before `reference`. */
function namesDeclaredBefore(scope: Node, reference: Node): string[] {
  const names: string[] = [];
  const stack = [scope.childForFieldName('body') ?? scope];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (!mayDeclareFor(current, reference)) continue;
    const declares = ['initialized_variable_definition', 'for_statement'].includes(current.type);
    const name = declares ? nameOf(current) : '';
    if (name) names.push(name);
    for (const child of current.namedChildren) if (child) stack.push(child);
  }
  return names;
}

/** Whether `node` starts before `reference` and, if it opens a scope, the scope contains the reference. */
function mayDeclareFor(node: Node, reference: Node): boolean {
  if (node.startIndex >= reference.startIndex) return false;
  return !ENCLOSING.has(node.type) || reference.endIndex <= node.endIndex;
}

/** Whether a `break` or `continue` sits in a loop of its own function, where it can be swapped for the other. */
export function isInLoop(node: Node): boolean {
  for (let scope = node.parent; scope; scope = scope.parent) {
    if (FUNCTIONS.has(scope.type) || scope.type === 'switch_statement') return false;
    if (['for_statement', 'while_statement', 'do_statement'].includes(scope.type)) return true;
  }
  return false;
}
