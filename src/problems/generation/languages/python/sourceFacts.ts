// code-gauge-allow-file duplicateLines -- Each grammar names its class definitions and child nodes in its own way, so each language reads them itself.
import type { Node } from '@willbooster/web-tree-sitter';

const BUILTIN_CLASSES = ['Turtle'];
const SCOPES = new Set(['module', 'function_definition', 'class_definition', 'lambda']);

export function meaningfulChildren(node: Node): Node[] {
  return node.namedChildren.filter((child): child is Node => !!child && child.type !== 'comment');
}

/** The classes a call can construct: the turtle class and the classes the program defines. */
export function classNames(node: Node): string[] {
  let root = node;
  while (root.parent) root = root.parent;
  const names = new Set(BUILTIN_CLASSES);
  const stack = [root];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current.type === 'class_definition') {
      const name = current.childForFieldName('name')?.text;
      if (name) names.add(name);
    }
    for (const child of current.namedChildren) if (child) stack.push(child);
  }
  return [...names];
}

export function isConstruction(call: Node): boolean {
  const callee = call.childForFieldName('function');
  return callee?.type === 'identifier' && classNames(call).includes(callee.text);
}

/** Whether an identifier reads a variable, as opposed to naming a binding, an attribute, a parameter, or a callee. */
export function isVariableUse(node: Node): boolean {
  const parent = node.parent;
  if (!parent) return false;
  if (['parameters', 'default_parameter', 'typed_parameter', 'lambda_parameters'].includes(parent.type)) return false;
  if (['function_definition', 'class_definition'].includes(parent.type)) return false;
  if (parent.type === 'keyword_argument') return parent.childForFieldName('value')?.id === node.id;
  if (parent.type === 'attribute') return parent.childForFieldName('object')?.id === node.id;
  if (parent.type === 'call') return parent.childForFieldName('function')?.id !== node.id;
  if (['assignment', 'for_statement'].includes(parent.type)) return parent.childForFieldName('left')?.id !== node.id;
  if (
    ['import_statement', 'import_from_statement', 'dotted_name', 'aliased_import', 'global_statement'].includes(
      parent.type
    )
  )
    return false;
  return !['self', 'True', 'False', 'None'].includes(node.text);
}

/**
 * The names a reference could be confused with: the parameters and plain assignment targets of its own scope,
 * read before the reference so that a confusion never names a variable that does not exist yet.
 */
export function visibleNames(node: Node): string[] {
  let scope = node.parent;
  while (scope && !SCOPES.has(scope.type)) scope = scope.parent;
  if (!scope) return [];
  const names = new Set([...parameterNames(scope), ...namesAssignedBefore(scope, node.startIndex)]);
  names.delete(node.text);
  return [...names];
}

function parameterNames(scope: Node): string[] {
  const parameters = scope.childForFieldName('parameters');
  return (parameters ? meaningfulChildren(parameters) : [])
    .map((parameter) => (parameter.type === 'identifier' ? parameter : parameter.childForFieldName('name')))
    .filter((name): name is Node => name?.type === 'identifier' && name.text !== 'self')
    .map((name) => name.text);
}

/** The plain names that the scope's own assignments and `for` loops bind before `index`. */
function namesAssignedBefore(scope: Node, index: number): string[] {
  const names: string[] = [];
  const stack = [scope.childForFieldName('body') ?? scope];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current.startIndex >= index || (current !== scope && SCOPES.has(current.type))) continue;
    const left = ['assignment', 'for_statement'].includes(current.type) ? current.childForFieldName('left') : undefined;
    if (left?.type === 'identifier') names.push(left.text);
    for (const child of current.namedChildren) if (child) stack.push(child);
  }
  return names;
}

/** Whether a `break` or `continue` sits in a loop of its own function, where it can be swapped for the other. */
export function isInLoop(node: Node): boolean {
  for (let scope = node.parent; scope; scope = scope.parent) {
    if (SCOPES.has(scope.type)) return false;
    if (['for_statement', 'while_statement'].includes(scope.type)) return true;
  }
  return false;
}
