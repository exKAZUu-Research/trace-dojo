import type { Node, Tree } from '@willbooster/web-tree-sitter';

import { meaningfulChildren } from '../../syntaxRanges';

const SCOPES = new Set(['source_file', 'function_declaration', 'method_declaration', 'func_literal']);
const NOT_VARIABLES = new Set(['_', 'iota']);
const DECLARING_PARENTS = new Set([
  'parameter_declaration',
  'variadic_parameter_declaration',
  'var_spec',
  'const_spec',
  'function_declaration',
  'labeled_statement',
  'inc_statement',
  'dec_statement',
]);
/** The constructs whose declarations a reference outside them cannot see. */
const ENCLOSING = new Set([
  'block',
  'for_statement',
  'if_statement',
  'expression_switch_statement',
  'type_switch_statement',
  'communication_case',
  'expression_case',
  'type_case',
  'default_case',
]);

function rootOf(node: Node): Node {
  let root = node;
  while (root.parent) root = root.parent;
  return root;
}

function descendants(node: Node, type: string): Node[] {
  const found: Node[] = [];
  const stack = [node];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current.type === type) found.push(current);
    for (const child of current.namedChildren) if (child) stack.push(child);
  }
  return found;
}

/** The functions that build a value, which a learner reads like Java's constructors: `NewTurtle` and `NewXxx`. */
export function constructorNames(node: Node): string[] {
  const names = new Set(['NewTurtle']);
  for (const declaration of descendants(rootOf(node), 'function_declaration')) {
    const name = declaration.childForFieldName('name')?.text;
    if (name?.startsWith('New')) names.add(name);
  }
  return [...names];
}

/** The struct types the program declares, whose composite literals build a value. */
export function structNames(node: Node): string[] {
  return descendants(rootOf(node), 'type_spec')
    .filter((spec) => spec.childForFieldName('type')?.type === 'struct_type')
    .flatMap((spec) => spec.childForFieldName('name')?.text ?? []);
}

/** The names of the methods and functions the program declares, which a call could confuse. */
export function declaredCallables(node: Node): string[] {
  const root = rootOf(node);
  return [
    ...descendants(root, 'method_declaration'),
    ...descendants(root, 'function_declaration').filter(
      (declaration) => declaration.childForFieldName('name')?.text !== 'main'
    ),
  ].flatMap((declaration) => declaration.childForFieldName('name')?.text ?? []);
}

export function isConstruction(node: Node): boolean {
  if (node.type === 'composite_literal') return structNames(node).includes(node.childForFieldName('type')?.text ?? '');
  const callee = node.childForFieldName('function');
  return callee?.type === 'identifier' && constructorNames(node).includes(callee.text);
}

/** The names that the imports bind, such as `strings` in `strings.Repeat`. */
function packageNames(node: Node): Set<string> {
  return new Set(
    descendants(rootOf(node), 'import_spec').flatMap((spec) => {
      const alias = spec.childForFieldName('name')?.text;
      const path = spec.childForFieldName('path')?.text.slice(1, -1);
      return alias ?? path?.split('/').at(-1) ?? [];
    })
  );
}

export function isBooleanLiteral(node: Node): boolean {
  return (
    node.type === 'identifier' &&
    (node.text === 'true' || node.text === 'false') &&
    isRead(node, true) &&
    isPredefined(node)
  );
}

export function isVariableUse(node: Node): boolean {
  return isRead(node) && !(['true', 'false', 'nil'].includes(node.text) && isPredefined(node));
}

function isPredefined(node: Node): boolean {
  for (let scope = node.parent; scope; scope = scope.parent) {
    if (
      (scope.type === 'type_case' || scope.type === 'default_case') &&
      scope.parent?.childForFieldName('alias')?.text === node.text
    )
      return false;
    if (!SCOPES.has(scope.type)) continue;
    if (scope.type === 'source_file') return !packageVariables(node, true).includes(node.text);
    if (parameterNames(scope).includes(node.text) || namesDeclaredBefore(scope, node, true).includes(node.text))
      return false;
  }
  return true;
}

function isRead(node: Node, allowKey = false): boolean {
  const parent = node.parent;
  if (!parent || NOT_VARIABLES.has(node.text)) return false;
  if (DECLARING_PARENTS.has(parent.type)) return false;
  if (parent.type === 'literal_element' && parent.parent?.childForFieldName('key')?.id === parent.id) {
    return allowKey;
  }
  if (parent.type === 'call_expression') return parent.childForFieldName('function')?.id !== node.id;
  if (parent.type === 'selector_expression') return !packageNames(node).has(node.text);
  if (parent.type === 'expression_list') {
    const holder = parent.parent;
    if (holder?.childForFieldName('alias')?.id === parent.id) return false;
    const isTarget =
      ['short_var_declaration', 'assignment_statement', 'range_clause'].includes(holder?.type ?? '') &&
      holder?.childForFieldName('left')?.id === parent.id;
    return !isTarget;
  }
  return true;
}

/**
 * The variables a reference could be confused with: the parameters of its function and the names declared in it
 * before the reference, and the package-level variables.
 */
export function visibleNames(node: Node): string[] {
  let scope = node.parent;
  while (scope && !SCOPES.has(scope.type)) scope = scope.parent;
  if (!scope) return [];
  const names = new Set([...packageVariables(node), ...parameterNames(scope), ...namesDeclaredBefore(scope, node)]);
  names.delete(node.text);
  for (const name of NOT_VARIABLES) names.delete(name);
  return [...names];
}

function packageVariables(node: Node, includeConstants = false): string[] {
  return meaningfulChildren(rootOf(node))
    .flatMap((child) => {
      if (child.type === 'var_declaration') return descendants(child, 'var_spec');
      if (includeConstants && child.type === 'const_declaration') return descendants(child, 'const_spec');
      return [];
    })
    .flatMap((spec) => spec.childrenForFieldName('name').map((name) => name.text));
}

function parameterNames(scope: Node): string[] {
  return ['receiver', 'parameters', 'result']
    .flatMap((field) => {
      const list = scope.childForFieldName(field);
      return list?.type === 'parameter_list' ? meaningfulChildren(list) : [];
    })
    .flatMap((parameter) => parameter.childrenForFieldName('name').map((name) => name.text));
}

interface LocalDeclaration {
  start: number;
  end: number;
  constant: boolean;
  names: string[];
}

const declarations = new WeakMap<Tree, Map<number, LocalDeclaration[]>>();

function namesDeclaredBefore(scope: Node, reference: Node, includeConstants = false): string[] {
  let scopes = declarations.get(scope.tree);
  if (!scopes) {
    scopes = new Map();
    declarations.set(scope.tree, scopes);
  }
  let locals = scopes.get(scope.id);
  if (!locals) {
    locals = localDeclarations(scope);
    scopes.set(scope.id, locals);
  }
  return locals
    .filter(
      ({ start, end, constant }) =>
        (includeConstants || !constant) && start <= reference.startIndex && reference.endIndex <= end
    )
    .flatMap(({ names }) => names);
}

function localDeclarations(scope: Node): LocalDeclaration[] {
  const locals: LocalDeclaration[] = [];
  const stack = [{ node: scope.childForFieldName('body') ?? scope, end: scope.endIndex }];
  while (stack.length > 0) {
    const { node, end } = stack.pop()!;
    if (node.type === 'func_literal') continue;
    const names = declaredNames(node);
    if (names.length > 0) locals.push({ start: node.endIndex, end, constant: node.type === 'const_spec', names });
    const childEnd = ENCLOSING.has(node.type) ? node.endIndex : end;
    for (const child of node.namedChildren) stack.push({ node: child, end: childEnd });
  }
  return locals;
}

function declaredNames(node: Node): string[] {
  if (node.type === 'var_spec' || node.type === 'const_spec')
    return node.childrenForFieldName('name').map((name) => name.text);
  const isShortDeclaration =
    ['short_var_declaration', 'range_clause'].includes(node.type) &&
    node.children.some((child) => child?.type === ':=');
  if (!isShortDeclaration) return [];
  return meaningfulChildren(node.childForFieldName('left') ?? node)
    .filter((name) => name.type === 'identifier')
    .map((name) => name.text);
}

/** Whether a `break` or `continue` sits in a loop of its own function, where it can be swapped for the other. */
export function isInLoop(node: Node): boolean {
  for (let scope = node.parent; scope; scope = scope.parent) {
    if (SCOPES.has(scope.type)) return false;
    if (['expression_switch_statement', 'type_switch_statement'].includes(scope.type)) return false;
    if (scope.type === 'for_statement') return true;
  }
  return false;
}
