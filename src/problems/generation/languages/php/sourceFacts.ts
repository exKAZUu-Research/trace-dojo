import type { Node } from '@willbooster/web-tree-sitter';

const BUILTIN_CLASSES = ['Turtle'];
/** The nodes that start a new set of local variables. */
const SCOPES = new Set(['program', 'function_definition', 'method_declaration', 'anonymous_function']);
const LOOPS = new Set(['for_statement', 'foreach_statement', 'while_statement', 'do_statement']);
const ASSIGNMENTS = new Set([
  'assignment_expression',
  'augmented_assignment_expression',
  'reference_assignment_expression',
]);
const DECLARING_PARENTS = new Set([
  'simple_parameter',
  'variadic_parameter',
  'property_promotion_parameter',
  'property_element',
  'static_variable_declaration',
  'global_declaration',
  'scoped_property_access_expression',
  'catch_clause',
  'by_ref',
  'list_literal',
]);

export function meaningfulChildren(node: Node): Node[] {
  return node.namedChildren.filter((child): child is Node => !!child && child.type !== 'comment');
}

/** The classes a `new` expression can construct: the turtle class and the classes the program defines. */
export function classNames(node: Node): string[] {
  let root = node;
  while (root.parent) root = root.parent;
  const names = new Set(BUILTIN_CLASSES);
  for (const definition of root.descendantsOfType('class_declaration')) {
    const name = definition.childForFieldName('name')?.text;
    if (name && !definition.children.some((child) => child.type === 'abstract_modifier')) names.add(name);
  }
  return [...names];
}

export function constructedClass(construction: Node): Node | undefined {
  return meaningfulChildren(construction).find(({ type }) => type === 'name' || type === 'qualified_name');
}

export function argumentList(call: Node): Node | undefined {
  return meaningfulChildren(call).find(({ type }) => type === 'arguments');
}

/** Whether a `$name` reads a local variable that a parameter or an earlier assignment has bound. */
export function isVariableUse(node: Node): boolean {
  const { parent } = node;
  if (!parent || node.text === '$this' || DECLARING_PARENTS.has(parent.type)) return false;
  if (ASSIGNMENTS.has(parent.type) && parent.childForFieldName('left')?.id === node.id) return false;
  return localNames(node).includes(node.text);
}

/** The names a reference could be confused with: the local variables bound where it stands, other than itself. */
export function visibleNames(node: Node): string[] {
  return localNames(node).filter((name) => name !== node.text);
}

export function localNames(node: Node): string[] {
  let scope = node.parent;
  while (scope && !SCOPES.has(scope.type)) scope = scope.parent;
  const names = new Set(scope ? namesBoundIn(scope, node.startIndex) : []);
  names.delete('$this');
  return [...names];
}

/** The variables that `part` of a scope binds before `index`, leaving out the scopes nested in it. */
function namesBoundIn(part: Node, index: number): string[] {
  const own = boundVariables(part).filter((variable) => bindingEnd(part, variable) <= index);
  const nested = part.namedChildren.filter((child) => child.startIndex < index && !SCOPES.has(child.type));
  return [...own.map(({ text }) => text), ...nested.flatMap((child) => namesBoundIn(child, index))];
}

function boundVariables(node: Node): Node[] {
  if (ASSIGNMENTS.has(node.type)) {
    const left = node.childForFieldName('left');
    return left?.type === 'list_literal' ? left.descendantsOfType('variable_name') : plainVariables([left]);
  }
  if (node.type === 'foreach_statement')
    return foreachTargets(node).flatMap((n) => n.descendantsOfType('variable_name'));
  if (['simple_parameter', 'variadic_parameter', 'property_promotion_parameter', 'catch_clause'].includes(node.type))
    return plainVariables([node.childForFieldName('name')]);
  return node.type === 'static_variable_declaration' ? plainVariables([node.childForFieldName('name')]) : [];
}

function plainVariables(nodes: (Node | null | undefined)[]): Node[] {
  return nodes.filter((node): node is Node => node?.type === 'variable_name');
}

/** An assignment binds its target once it ends; a loop, a parameter list or a `catch` binds it before the body runs. */
function bindingEnd(binder: Node, variable: Node): number {
  return ASSIGNMENTS.has(binder.type) ? binder.endIndex : variable.endIndex;
}

/** The parts of a `foreach` header after `as`. */
export function foreachTargets(loop: Node): Node[] {
  const body = loop.childForFieldName('body');
  return meaningfulChildren(loop)
    .slice(1)
    .filter(({ id }) => id !== body?.id);
}

/** The other properties of the same kind in the class that holds `node`, spelled as `node` spells its own. */
export function sameKindMembers(node: Node): string[] {
  const prefix = node.type === 'scoped_property_access_expression' ? 'self::$' : '$this->';
  if (!node.text.startsWith(prefix)) return [];
  let owner = node.parent;
  while (owner && owner.type !== 'class_declaration') owner = owner.parent;
  if (!owner) return [];
  return propertyNames(owner, prefix === 'self::$')
    .map((name) => prefix + name)
    .filter((member) => member !== node.text);
}

function propertyNames(owner: Node, isStatic: boolean): string[] {
  return owner
    .descendantsOfType(['property_declaration', 'property_promotion_parameter'])
    .filter(({ children }) => children.some(({ type }) => type === 'static_modifier') === isStatic)
    .flatMap((declaration) =>
      declaration.type === 'property_declaration' ? declaration.descendantsOfType('property_element') : [declaration]
    )
    .flatMap((element) => element.childForFieldName('name')?.text.slice(1) ?? []);
}

/** Whether a `break` or `continue` leaves a loop rather than a `switch`, where PHP gives both the same meaning. */
export function isInLoop(node: Node): boolean {
  for (let scope = node.parent; scope; scope = scope.parent) {
    if (SCOPES.has(scope.type) || scope.type === 'switch_statement') return false;
    if (LOOPS.has(scope.type)) return true;
  }
  return false;
}
