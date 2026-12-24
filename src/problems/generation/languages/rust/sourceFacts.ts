import type { Node } from '@willbooster/web-tree-sitter';

/** Function bodies see none of the variables around them; the problems use no closures. */
const SCOPES = new Set(['source_file', 'function_item', 'closure_expression']);
const LOOPS = new Set(['for_expression', 'while_expression', 'loop_expression']);
const NAMING_PARENTS = new Set([
  'function_item',
  'function_signature_item',
  'const_item',
  'mod_item',
  'enum_variant',
  'scoped_identifier',
  'scoped_type_identifier',
  'macro_invocation',
  'use_declaration',
  'use_list',
  'scoped_use_list',
  'label',
]);

export function meaningfulChildren(node: Node): Node[] {
  return node.namedChildren.filter((child): child is Node => !!child && child.type !== 'line_comment');
}

export function rootOf(node: Node): Node {
  let root = node;
  while (root.parent) root = root.parent;
  return root;
}

/** The nodes of the given types at or below `node`, in source order. */
export function descendants(node: Node, ...types: string[]): Node[] {
  return node.descendantsOfType(types).filter((found): found is Node => !!found);
}

/** The types whose `new` builds a value: the turtle and the program's own structs. */
export function constructibleTypes(node: Node): string[] {
  const own = descendants(rootOf(node), 'impl_item').flatMap((item) => {
    const functions = item.childForFieldName('body')?.namedChildren ?? [];
    return functions.some((member) => member?.childForFieldName('name')?.text === 'new')
      ? (item.childForFieldName('type')?.text ?? [])
      : [];
  });
  return [...new Set(['Turtle', ...own])];
}

/** Whether a node builds a value: `Turtle::new(…)`, the `new` of a program's struct, or a struct expression. */
export function isConstruction(node: Node): boolean {
  if (node.type === 'struct_expression') return true;
  const callee = node.type === 'call_expression' ? node.childForFieldName('function') : undefined;
  return (
    callee?.type === 'scoped_identifier' &&
    callee.childForFieldName('name')?.text === 'new' &&
    constructibleTypes(node).includes(callee.childForFieldName('path')?.text ?? '')
  );
}

/** The names of the program's functions and methods other than `main`, which a call could confuse. */
export function declaredCallables(node: Node): string[] {
  const names = descendants(rootOf(node), 'function_item').flatMap(
    (item) => item.childForFieldName('name')?.text ?? []
  );
  return [...new Set(names)].filter((name) => name !== 'main' && name !== 'new');
}

/** The other variants of the enum that a path such as `DrawError::Colored` names a variant of. */
export function siblingVariants(path: Node): string[] {
  const type = path.childForFieldName('path')?.text;
  const item = descendants(rootOf(path), 'enum_item').find((found) => found.childForFieldName('name')?.text === type);
  if (!item) return [];
  return descendants(item, 'enum_variant')
    .flatMap((variant) => variant.childForFieldName('name')?.text ?? [])
    .map((name) => `${type}::${name}`);
}

/** Whether a name inside a pattern binds a variable, as opposed to naming a constant or an enum's variant. */
export function isPatternBinding(node: Node): boolean {
  return /^\p{Ll}/u.test(node.text) || node.text.startsWith('_');
}

/** Whether an identifier reads or writes a variable, as opposed to binding one or naming another kind of item. */
export function isVariableUse(node: Node): boolean {
  if (!node.parent || NAMING_PARENTS.has(node.parent.type) || isInPattern(node)) return false;
  return node.parent.type !== 'call_expression' || node.parent.childForFieldName('function')?.id !== node.id;
}

export function isInPattern(node: Node): boolean {
  for (let child = node, parent = node.parent; parent; child = parent, parent = parent.parent) {
    if (parent.type === 'match_pattern') return parent.childForFieldName('condition')?.id !== child.id;
    if (['parameter', 'let_declaration', 'for_expression', 'let_condition'].includes(parent.type))
      return parent.childForFieldName('pattern')?.id === child.id;
    if (parent.type.endsWith('_expression') || parent.type === 'block' || parent.type === 'arguments') return false;
  }
  return false;
}

/** The names a reference could be confused with: those its function binds before it. */
export function visibleNames(node: Node): string[] {
  let scope = node.parent;
  while (scope && !SCOPES.has(scope.type)) scope = scope.parent;
  if (!scope) return [];
  const names = descendants(scope, 'identifier')
    .filter((name) => name.startIndex < node.startIndex && isInPattern(name) && isPatternBinding(name))
    .map((name) => name.text);
  return [...new Set(names)].filter((name) => name !== node.text && name !== '_');
}

/** Whether a `break` or `continue` sits in a loop of its own function, where it can be swapped for the other. */
export function isInLoop(node: Node): boolean {
  for (let scope = node.parent; scope && !SCOPES.has(scope.type); scope = scope.parent)
    if (LOOPS.has(scope.type)) return true;
  return false;
}

/** The final expression of a function with a return type, which gives its value without `return`. */
export function resultExpression(functionItem: Node): Node | undefined {
  if (!functionItem.childForFieldName('return_type')) return;
  const last = meaningfulChildren(functionItem.childForFieldName('body') ?? functionItem).at(-1);
  if (!last || /_(?:declaration|item)$/.test(last.type)) return;
  if (last.type !== 'expression_statement') return last;
  // The parser also wraps a final `if` or `match` in a statement, which gives its value unless a semicolon ends it.
  return last.text.endsWith(';') ? undefined : meaningfulChildren(last)[0];
}
