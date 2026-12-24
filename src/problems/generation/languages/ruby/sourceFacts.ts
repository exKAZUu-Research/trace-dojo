// code-gauge-allow-file duplicateLines -- Each grammar names its class definitions and child nodes in its own way, so each language reads them itself.
import type { Node } from '@willbooster/web-tree-sitter';

const BUILTIN_CLASSES = ['Turtle'];
/** The nodes that start a new set of local variables; a block sees the variables of the scope around it. */
const SCOPES = new Set(['program', 'method', 'singleton_method', 'class', 'module', 'singleton_class']);
const BLOCKS = new Set(['block', 'do_block']);
const LOOPS = new Set(['while', 'until', 'for', 'while_modifier', 'until_modifier', ...BLOCKS]);
/** The methods whose block a lecture on loops teaches; the generator treats their calls as loop headers. */
export const ITERATORS = new Set(['times', 'upto', 'downto', 'step', 'each', 'each_with_index']);
const NON_READING_PARENTS = new Set([
  'method_parameters',
  'block_parameters',
  'lambda_parameters',
  'optional_parameter',
  'keyword_parameter',
  'splat_parameter',
  'block_parameter',
  'left_assignment_list',
  'method',
  'singleton_method',
  'class',
  'module',
]);

export function meaningfulChildren(node: Node): Node[] {
  return node.namedChildren.filter((child): child is Node => !!child && child.type !== 'comment');
}

/** The classes a `new` call can construct: the turtle class and the classes the program defines. */
export function classNames(node: Node): string[] {
  let root = node;
  while (root.parent) root = root.parent;
  const names = new Set(BUILTIN_CLASSES);
  const stack = [root];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current.type === 'class') {
      const name = current.childForFieldName('name')?.text;
      if (name) names.add(name);
    }
    for (const child of current.namedChildren) if (child) stack.push(child);
  }
  return [...names];
}

export function isConstruction(call: Node): boolean {
  const receiver = call.childForFieldName('receiver');
  return (
    call.type === 'call' &&
    call.childForFieldName('method')?.text === 'new' &&
    receiver?.type === 'constant' &&
    classNames(call).includes(receiver.text)
  );
}

export function isIteration(call: Node): boolean {
  const block = call.childForFieldName('block');
  return call.type === 'call' && !!block && ITERATORS.has(call.childForFieldName('method')?.text ?? '');
}

/**
 * Whether an identifier reads a local variable. Ruby spells a call without arguments as a bare name, so a name
 * reads a variable only where a parameter or an earlier assignment has bound it.
 */
export function isVariableUse(node: Node): boolean {
  const parent = node.parent;
  if (!parent || NON_READING_PARENTS.has(parent.type)) return false;
  if (parent.type === 'call' && parent.childForFieldName('method')?.id === node.id) return false;
  if (parent.type === 'assignment' && parent.childForFieldName('left')?.id === node.id) return false;
  if (parent.type === 'for' && parent.childForFieldName('pattern')?.id === node.id) return false;
  return localNames(node).includes(node.text);
}

/** The names a reference could be confused with: the local variables bound where it stands, other than itself. */
export function visibleNames(node: Node): string[] {
  return localNames(node).filter((name) => name !== node.text);
}

function localNames(node: Node): string[] {
  const names = new Set<string>();
  let scope = node.parent;
  for (; scope && !SCOPES.has(scope.type); scope = scope.parent)
    if (BLOCKS.has(scope.type)) for (const name of parameterNames(scope)) names.add(name);
  if (!scope) return [];
  for (const name of parameterNames(scope)) names.add(name);
  for (const name of namesAssignedBefore(scope, node)) names.add(name);
  return [...names];
}

function parameterNames(scope: Node): string[] {
  const parameters = scope.childForFieldName('parameters');
  return (parameters ? meaningfulChildren(parameters) : [])
    .map((parameter) => (parameter.type === 'identifier' ? parameter : parameter.childForFieldName('name')))
    .filter((name): name is Node => name?.type === 'identifier')
    .map((name) => name.text);
}

/** The plain names that the scope's assignments bind before `node`, outside blocks that do not hold `node`. */
function namesAssignedBefore(scope: Node, node: Node): string[] {
  const names: string[] = [];
  const stack = [scope];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (!mayBind(current, scope, node)) continue;
    names.push(...boundNames(current, node.startIndex));
    for (const child of current.namedChildren) if (child) stack.push(child);
  }
  return names;
}

/** Whether `current` can hold an assignment visible at `node`: it starts earlier and opens no scope that hides it. */
function mayBind(current: Node, scope: Node, node: Node): boolean {
  if (current.startIndex >= node.startIndex) return false;
  if (current !== scope && SCOPES.has(current.type)) return false;
  return !BLOCKS.has(current.type) || (current.startIndex <= node.startIndex && node.endIndex <= current.endIndex);
}

/** The names `current` binds by `index`: an assignment binds it once it ends, a `for` loop before its body runs. */
function boundNames(current: Node, index: number): string[] {
  if (current.type === 'for') {
    const pattern = current.childForFieldName('pattern');
    return pattern?.type === 'identifier' && pattern.endIndex <= index ? [pattern.text] : [];
  }
  if (!['assignment', 'operator_assignment'].includes(current.type) || current.endIndex > index) return [];
  const left = current.childForFieldName('left');
  const targets = left?.type === 'left_assignment_list' ? meaningfulChildren(left) : [left];
  return targets.filter((target) => target?.type === 'identifier').map((target) => target!.text);
}

/** The other instance or class variables of the class that holds `node`, which a reference could be confused with. */
export function sameKindMembers(node: Node): string[] {
  let owner = node.parent;
  while (owner && owner.type !== 'class' && owner.type !== 'module') owner = owner.parent;
  if (!owner) return [];
  const names = new Set<string>();
  const stack = [owner];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current.type === node.type) names.add(current.text);
    for (const child of current.namedChildren) if (child) stack.push(child);
  }
  names.delete(node.text);
  return [...names];
}

/** Whether a `break` or `next` sits in a loop or block of its own method, where it can be swapped for the other. */
export function isInLoop(node: Node): boolean {
  for (let scope = node.parent; scope; scope = scope.parent) {
    if (SCOPES.has(scope.type)) return false;
    if (LOOPS.has(scope.type)) return true;
  }
  return false;
}
