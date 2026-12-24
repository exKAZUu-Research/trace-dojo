import type { Node } from '@willbooster/web-tree-sitter';

const BUILTIN_CLASSES = ['Turtle'];
const SCOPES = new Set([
  'program',
  'function_declaration',
  'function_expression',
  'arrow_function',
  'method_definition',
  'class_body',
]);
const LOOPS = new Set(['for_statement', 'for_in_statement', 'while_statement', 'do_statement']);
const PARAMETERS = new Set(['required_parameter', 'optional_parameter']);
/** The field of each node type that names the variable it declares. */
const BINDING_FIELDS: Record<string, string> = { variable_declarator: 'name', for_in_statement: 'left' };

export function meaningfulChildren(node: Node): Node[] {
  return node.namedChildren.filter((child): child is Node => !!child && child.type !== 'comment');
}

/** Types, interfaces and strings hold no edit a learner traces: changing them only makes a type error. */
export function isOpaque(node: Node): boolean {
  return (
    node.type === 'comment' ||
    node.type === 'string' ||
    node.type === 'template_string' ||
    node.type === 'type_annotation' ||
    node.type === 'type_arguments' ||
    node.type === 'implements_clause' ||
    node.type === 'interface_declaration' ||
    node.type === 'type_alias_declaration' ||
    node.type === 'abstract_method_signature' ||
    node.type === 'method_signature'
  );
}

/** The classes a `new` expression can construct: the turtle class and the concrete classes the program defines. */
export function classNames(node: Node): string[] {
  let root = node;
  while (root.parent) root = root.parent;
  const names = new Set(BUILTIN_CLASSES);
  for (const declaration of root.descendantsOfType('class_declaration')) {
    const name = declaration?.childForFieldName('name')?.text;
    if (name) names.add(name);
  }
  return [...names];
}

/** Whether an identifier reads a variable, as opposed to naming a binding, a parameter, a callee, or a class. */
export function isVariableUse(node: Node): boolean {
  const parent = node.parent;
  if (!parent) return false;
  const is = (field: string): boolean => parent.childForFieldName(field)?.id === node.id;
  if (parent.type === 'variable_declarator') return is('value');
  if (PARAMETERS.has(parent.type) || parent.type === 'rest_pattern') return is('value');
  if (parent.type === 'for_in_statement') return is('right');
  if (parent.type === 'call_expression') return !is('function');
  if (parent.type === 'new_expression') return !is('constructor');
  if (parent.type === 'member_expression') return is('object');
  if (parent.type === 'binary_expression' && parent.childForFieldName('operator')?.text === 'instanceof')
    return is('left');
  return !['function_declaration', 'class_declaration', 'catch_clause', 'extends_clause'].includes(parent.type);
}

/**
 * The names a reference could be confused with: the parameters and variables of its own function, declared before the
 * reference so that a confusion never names a variable that does not exist yet.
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
  const parameters = scope.childForFieldName('parameters');
  return (parameters ? meaningfulChildren(parameters) : [])
    .map((parameter) => parameter.childForFieldName('pattern'))
    .filter((name): name is Node => name?.type === 'identifier')
    .map((name) => name.text);
}

function namesDeclaredBefore(scope: Node, index: number): string[] {
  const names: string[] = [];
  const stack = [scope.childForFieldName('body') ?? scope];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current.startIndex >= index || (current !== scope && SCOPES.has(current.type))) continue;
    const field = BINDING_FIELDS[current.type];
    const name = field ? current.childForFieldName(field) : undefined;
    if (name?.type === 'identifier') names.push(name.text);
    for (const child of current.namedChildren) if (child) stack.push(child);
  }
  return names;
}

/** Whether a `break` or `continue` sits in a loop of its own function, outside a `switch` that a `break` would end. */
export function isSwappableJump(node: Node): boolean {
  if (node.childForFieldName('label')) return false;
  for (let scope = node.parent; scope; scope = scope.parent) {
    if (SCOPES.has(scope.type)) return false;
    if (node.type === 'break_statement' && scope.type === 'switch_statement') return false;
    if (LOOPS.has(scope.type)) return true;
  }
  return false;
}
