import type { Node } from '@willbooster/web-tree-sitter';

/** The data types of the Prelude that problems use, whose constructors an edit may confuse with one another. */
const PRELUDE_TYPES = [
  ['Nothing', 'Just'],
  ['Left', 'Right'],
];
const TURTLE_CONSTRUCTIONS = new Set(['newTurtle', 'newTurtleAt']);
const PATTERN_PARENTS = new Set([
  'patterns',
  'tuple',
  'list',
  'apply',
  'parens',
  'record',
  'as',
  'strict',
  'irrefutable',
]);

export function meaningfulChildren(node: Node): Node[] {
  return node.namedChildren.filter((child): child is Node => !!child && child.type !== 'comment');
}

/** The function an application applies, found by following the `function` fields of a curried application. */
export function applicationHead(node: Node): Node | undefined {
  let current: Node | null = node;
  while (current?.type === 'apply') current = current.childForFieldName('function');
  return current ?? undefined;
}

/** The arguments of a curried application, in order. */
export function applicationArguments(node: Node): Node[] {
  const args: Node[] = [];
  let current: Node | null = node;
  while (current?.type === 'apply') {
    const argument = current.childForFieldName('argument');
    if (argument) args.unshift(argument);
    current = current.childForFieldName('function');
  }
  return args;
}

/** Whether an application is the whole of a curried application rather than the partial one inside it. */
export function isOutermostApplication(node: Node): boolean {
  return (
    node.type === 'apply' &&
    !(node.parent?.type === 'apply' && node.parent.childForFieldName('function')?.id === node.id)
  );
}

/** Whether an application creates a turtle or a value of a data type that the program or the Prelude defines. */
export function isConstruction(node: Node): boolean {
  const head = applicationHead(node);
  return head?.type === 'constructor' || (head?.type === 'variable' && TURTLE_CONSTRUCTIONS.has(head.text));
}

/** The other constructors of the data type that `constructor` belongs to. */
export function siblingConstructors(constructor: Node): string[] {
  const groups = [...PRELUDE_TYPES, ...dataTypes(rootOf(constructor)).map(({ constructors }) => constructors)];
  return (groups.find((group) => group.includes(constructor.text)) ?? []).filter((name) => name !== constructor.text);
}

/** The field names of the records that the program declares, grouped by data type. */
export function recordFields(node: Node): string[][] {
  return dataTypes(rootOf(node)).map(({ fields }) => fields);
}

function dataTypes(root: Node): { constructors: string[]; fields: string[] }[] {
  const types: { constructors: string[]; fields: string[] }[] = [];
  for (const declaration of descendants(root, 'data_type')) {
    const constructors = descendants(declaration, 'data_constructor')
      .map((constructor) => descendants(constructor, 'constructor')[0]?.text)
      .filter((name): name is string => name !== undefined);
    const fields = descendants(declaration, 'field_name').map((field) => field.text);
    types.push({ constructors, fields });
  }
  return types;
}

/**
 * Whether a variable reads a value that the program binds, as opposed to binding a name, naming a field,
 * or naming a library function.
 */
export function isVariableUse(node: Node): boolean {
  if (node.type !== 'variable' || isBinding(node)) return false;
  const parent = node.parent;
  if (!parent || parent.type === 'field_name' || parent.type === 'signature') return false;
  if (parent.type === 'apply' && parent.childForFieldName('function')?.id === node.id) return false;
  return visibleNames(node, true).includes(node.text);
}

/**
 * The names a reference could be confused with: the parameters of its functions and lambdas, the names in
 * their `where` clauses, the names that the statements of its `do` blocks bind before it, and the program's top-level
 * constants.
 */
export function visibleNames(node: Node, includeSelf = false): string[] {
  const names = new Set<string>();
  for (let scope = node.parent; scope; scope = scope.parent)
    for (const name of scopeNames(scope, node)) names.add(name);
  if (!includeSelf) names.delete(node.text);
  return [...names];
}

/** The names that `scope` binds for code at `node`. */
function scopeNames(scope: Node, node: Node): string[] {
  if (['function', 'lambda', 'alternative'].includes(scope.type)) {
    const patterns = scope.childForFieldName(scope.type === 'alternative' ? 'pattern' : 'patterns');
    return [...(patterns ? patternNames(patterns) : []), ...whereNames(scope)];
  }
  if (scope.type === 'bind') return whereNames(scope);
  if (scope.type === 'do')
    return meaningfulChildren(scope)
      .filter((statement) => statement.startIndex < node.startIndex)
      .flatMap(statementNames);
  return scope.type === 'declarations' ? constantNames(scope) : [];
}

function statementNames(statement: Node): string[] {
  if (statement.type === 'bind') {
    const pattern = statement.childForFieldName('pattern');
    return pattern ? patternNames(pattern) : [];
  }
  if (statement.type !== 'let') return [];
  return descendants(statement, 'bind').flatMap((bind) => {
    const name = bind.childForFieldName('name');
    if (name) return [name.text];
    const pattern = bind.childForFieldName('pattern');
    return pattern ? patternNames(pattern) : [];
  });
}

function whereNames(definition: Node): string[] {
  const bindings = definition.childForFieldName('binds')?.childForFieldName('binds');
  return bindings ? constantNames(bindings) : [];
}

function constantNames(declarations: Node): string[] {
  return meaningfulChildren(declarations)
    .filter((declaration) => declaration.type === 'bind')
    .map((declaration) => declaration.childForFieldName('name')?.text)
    .filter((name): name is string => name !== undefined && name !== 'main');
}

function patternNames(pattern: Node): string[] {
  return pattern.type === 'variable' ? [pattern.text] : descendants(pattern, 'variable').map((name) => name.text);
}

function isBinding(node: Node): boolean {
  let child = node;
  for (let parent = node.parent; parent; child = parent, parent = parent.parent) {
    if (['function', 'bind'].includes(parent.type) && parent.childForFieldName('name')?.id === child.id) return true;
    if (parent.childForFieldName('patterns')?.id === child.id) return true;
    if (parent.childForFieldName('pattern')?.id === child.id) return true;
    if (!PATTERN_PARENTS.has(parent.type)) return false;
  }
  return false;
}

/** Whether a node sits in a function that calls itself, which is how a Haskell program repeats. */
export function isInRecursiveFunction(node: Node): boolean {
  for (let scope = node.parent; scope; scope = scope.parent) {
    if (scope.type !== 'function') continue;
    const name = scope.childForFieldName('name')?.text;
    return descendants(scope, 'apply').some((apply) => applicationHead(apply)?.text === name);
  }
  return false;
}

function rootOf(node: Node): Node {
  let root = node;
  while (root.parent) root = root.parent;
  return root;
}

function descendants(node: Node, type: string): Node[] {
  return node.descendantsOfType(type).filter((child): child is Node => !!child);
}
