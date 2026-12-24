import type { Node } from '@willbooster/web-tree-sitter';

const LOOPS = new Set(['while_statement', 'for_statement', 'c_style_for_statement']);
/** Commands that other rules than `call` expose, or that take no part in what a lecture teaches. */
const NON_CALLS = new Set(['turtle_new', 'echo', 'return', 'exit', 'break', 'continue', 'true']);
const ASSIGNMENT_OPERATORS = new Set(['=', '+=', '-=', '*=', '/=', '%=']);

export function descendants(root: Node): Node[] {
  const nodes: Node[] = [];
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop()!;
    nodes.push(node);
    for (const child of node.namedChildren.toReversed()) if (child) stack.push(child);
  }
  return nodes;
}

/** The nodes of a field, without the separators such as `;` that the grammar files under the same field. */
export function fieldNodes(node: Node, name: string): Node[] {
  return node.childrenForFieldName(name).filter((child): child is Node => !!child && child.isNamed);
}

export function commandName(node: Node): string | undefined {
  return node.type === 'command' ? node.childForFieldName('name')?.text : undefined;
}

export function isCall(node: Node): boolean {
  const name = commandName(node);
  return name !== undefined && !NON_CALLS.has(name);
}

export function isConstruction(node: Node): boolean {
  return commandName(node) === 'turtle_new';
}

/** The expression inside `(( ))` or `[[ ]]`, or the node itself: what a learner reads as the condition. */
export function innerExpression(node: Node): Node {
  if (node.type !== 'arithmetic_command' && node.type !== 'test_command') return node;
  const inner = node.namedChildren.filter((child) => !!child);
  return inner.length === 1 && inner[0] ? inner[0] : node;
}

/** The expansion that a quoted word such as `"$t"` consists of, whose quotes belong to it. */
export function quotedExpansion(node: Node): Node | undefined {
  if (node.type !== 'string' || node.namedChildCount !== 1) return;
  const child = node.namedChildren[0];
  return child && ['simple_expansion', 'expansion'].includes(child.type) ? child : undefined;
}

export function isQuotedAlone(node: Node): boolean {
  return !!node.parent && quotedExpansion(node.parent)?.id === node.id;
}

export function isArithmeticAssignment(node: Node): boolean {
  return node.type === 'binary_expression' && ASSIGNMENT_OPERATORS.has(node.childForFieldName('operator')?.text ?? '');
}

/** The name an expansion such as `$x` or `$1`, or a bare `x` inside `(( ))`, reads as one value. */
export function variableRead(node: Node): string | undefined {
  if (node.type === 'simple_expansion') {
    const name = node.namedChildren[0]?.text ?? '';
    return /^(?:[A-Za-z_]\w*|[1-9])$/.test(name) ? name : undefined;
  }
  if (node.type !== 'variable_name') return;
  const { parent } = node;
  if (!parent) return;
  if (parent.type === 'subscript')
    return parent.childForFieldName('index')?.id === node.id && !isRecord(parent) ? node.text : undefined;
  if (
    ['postfix_expression', 'unary_expression', 'parenthesized_expression', 'arithmetic_expansion'].includes(parent.type)
  )
    return node.text;
  if (parent.type !== 'binary_expression') return;
  return isArithmeticAssignment(parent) && parent.childForFieldName('left')?.id === node.id ? undefined : node.text;
}

/** Whether a subscript names a field of an associative array, as `robot[speed]` does. */
export function isRecord(subscript: Node): boolean {
  const name = subscript.childForFieldName('name')?.text;
  return descendants(rootOf(subscript)).some(
    (node) =>
      node.type === 'declaration_command' &&
      node.text.startsWith('declare -A') &&
      fieldNodes(node, 'argument').some(
        (argument) => (argument.childForFieldName('name')?.text ?? argument.text) === name
      )
  );
}

/** The other word keys the program uses with the same associative array, which a learner could confuse. */
export function otherKeys(subscript: Node): string[] {
  const name = subscript.childForFieldName('name')?.text;
  const own = subscript.childForFieldName('index')?.text;
  const keys = descendants(rootOf(subscript))
    .filter((node) => node.type === 'subscript' && node.childForFieldName('name')?.text === name)
    .map((node) => node.childForFieldName('index')?.text ?? '');
  return [...new Set(keys)].filter((key) => key !== own && /^[A-Za-z_]\w*$/.test(key));
}

/** The names bound before `node` in its own function or, outside functions, at the top level, other than itself. */
export function visibleNames(node: Node, own: string): string[] {
  const scope = functionOf(node) ?? rootOf(node);
  const names = new Set<string>();
  for (const current of descendants(scope)) {
    if ((functionOf(current) ?? rootOf(current)).id !== scope.id) continue;
    if (current.type === 'special_variable_name' && /^[1-9]$/.test(current.text)) names.add(current.text);
    else if (current.startIndex < node.startIndex) for (const name of boundNames(current)) names.add(name);
  }
  names.delete(own);
  return [...names];
}

function boundNames(node: Node): string[] {
  if (node.type === 'variable_assignment' || node.type === 'for_statement') {
    const name = node.childForFieldName(node.type === 'for_statement' ? 'variable' : 'name');
    return name?.type === 'variable_name' && node.childForFieldName('value')?.type !== 'array' ? [name.text] : [];
  }
  if (isArithmeticAssignment(node)) {
    const left = node.childForFieldName('left');
    return left?.type === 'variable_name' ? [left.text] : [];
  }
  if (!isConstruction(node)) return [];
  const target = fieldNodes(node, 'argument')[0]?.text ?? '';
  return /^[A-Za-z_]\w*$/.test(target) ? [target] : [];
}

function functionOf(node: Node): Node | undefined {
  for (let scope = node.parent; scope; scope = scope.parent) if (scope.type === 'function_definition') return scope;
  return;
}

function rootOf(node: Node): Node {
  let root = node;
  while (root.parent) root = root.parent;
  return root;
}

/** Whether a `break` or `continue` sits in a loop of its own function, where it can be swapped for the other. */
export function isInLoop(node: Node): boolean {
  for (let scope = node.parent; scope; scope = scope.parent) {
    if (scope.type === 'function_definition') return false;
    if (LOOPS.has(scope.type)) return true;
  }
  return false;
}
