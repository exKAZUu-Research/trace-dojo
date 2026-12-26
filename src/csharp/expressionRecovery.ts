import type { Node } from '@willbooster/web-tree-sitter';

export const NESTING: Record<string, number> = { '(': 1, '[': 1, ')': -1, ']': -1 };

interface RecoveredRange {
  start: number;
  operandEnd?: number;
  end: number;
}

// C# binds a conditional assignment inside a binary operand. Recovery can instead close the enclosing
// argument list early. A bare switch expression also needs grouping to reach the statement check (CS0201).
export function groupRecoveredExpressions(
  root: Node,
  source: string
): { text: string; inserted: Set<number> } | undefined {
  const inserted = new Set<number>();
  let text = '';
  let start = 0;
  const insert = (position: number, token: '(' | ')'): void => {
    text += source.slice(start, position);
    inserted.add(text.length);
    text += token;
    start = position;
  };
  const candidates = root.descendantsOfType(['conditional_access_expression', 'ERROR']);
  const argumentsByStart = recoveredArguments(root, candidates, source);
  for (const node of candidates) {
    if (node.startIndex < start) continue;
    const range = node.isError ? recoveredSwitchRange(node) : argumentsByStart.get(node.startIndex);
    if (!range) continue;
    insert(range.start, '(');
    if (range.operandEnd !== undefined) {
      insert(range.start, '(');
      insert(range.operandEnd, ')');
    }
    insert(range.end, ')');
  }
  return inserted.size > 0 ? { text: text + source.slice(start), inserted } : undefined;
}

interface PendingCall {
  statementEnd: number;
  start?: number;
}

function recoveredArguments(root: Node, candidates: Node[], source: string): Map<number, RecoveredRange> {
  const ranges = new Map<number, RecoveredRange>();
  const targets = conditionalTargets(candidates, source);
  if (targets.size === 0) return ranges;
  // Recovery can swallow later arguments. Match each target to the next source delimiter at its call depth.
  const stack: (PendingCall | undefined)[] = [];
  let previous = '';
  for (const token of leavesOf(root)) {
    if (!isSourceToken(token)) continue;
    const call = pendingCall(stack, token);
    if (call && targets.has(token.startIndex) && /^(?:[+*/%&|^-]|<<|>>>?|\?\?|&&|\|\||[<>]=?|[!=]=)$/u.test(previous))
      call.start ??= token.startIndex;
    if (call?.start !== undefined && endsArgument(token)) {
      ranges.set(call.start, { start: call.start, end: token.startIndex });
      call.start = undefined;
    }
    updateCallStack(stack, token);
    previous = token.type;
  }
  return ranges;
}

function pendingCall(stack: (PendingCall | undefined)[], token: Node): PendingCall | undefined {
  const call = stack.at(-1);
  if (call && (token.startIndex >= call.statementEnd || token.type === ';')) {
    stack.pop();
    return undefined;
  }
  return call;
}

function conditionalTargets(candidates: Node[], source: string): Set<number> {
  const targets = new Set<number>();
  for (const node of candidates) {
    if (!node.isError && /^\s*(?:[+*/%&|^-]|<<|>>>?|\?\?)?=(?!=|>)/u.test(source.slice(node.endIndex)))
      targets.add(node.startIndex);
  }
  return targets;
}

function endsArgument(token: Node): boolean {
  return token.type === ')' || (token.type === ',' && token.parent?.type !== 'type_argument_list');
}

function updateCallStack(stack: (PendingCall | undefined)[], token: Node): void {
  const depth = delimiterDepth(token);
  if (depth > 0) {
    const parent = token.parent;
    stack.push(
      parent?.type === 'argument_list' && parent.hasError
        ? { statementEnd: enclosingStatement(parent).endIndex }
        : undefined
    );
  } else if (depth < 0) stack.pop();
}

function delimiterDepth(token: Node): number {
  if (token.type === '{') return 1;
  if (token.type === '}') return -1;
  return NESTING[token.type] ?? 0;
}

function recoveredSwitchRange(error: Node): RecoveredRange | undefined {
  const keyword = error.children.find((token) => token.type === 'switch');
  if (!keyword) return undefined;
  const statement = enclosingStatement(error);
  // The arms may extend into the following block or share a recovery node with a later case.
  const tokens = leavesOf(statement.parent ?? statement).filter(
    (token) => token.startIndex >= statement.startIndex && isSourceToken(token)
  );
  const index = tokens.findIndex((token) => token.id === keyword.id);
  if (index === -1) return undefined;
  // A recovered case body can share an ERROR with the enclosing switch statement.
  const start = switchOperandStart(tokens, index);
  if (start === undefined || start >= keyword.startIndex) return undefined;
  const operand = { start, operandEnd: keyword.startIndex };
  if (tokens[index + 1]?.type !== '{') return undefined;
  let depth = 0;
  for (const token of tokens.slice(index + 1)) {
    if (token.type === '{') depth++;
    if (token.type === '}' && --depth === 0) return { ...operand, end: token.endIndex };
  }
  return undefined;
}

export function isSourceToken(token: Node): boolean {
  return !token.isMissing && token.type !== 'comment';
}

function switchOperandStart(tokens: Node[], index: number): number | undefined {
  let depth = 0;
  for (let i = index - 1; i >= 0; i--) {
    const token = tokens[i];
    if (depth === 0 && isStatementBoundary(token)) return tokens[i + 1].startIndex;
    depth -= NESTING[token.type] ?? 0;
  }
  return tokens[0]?.startIndex;
}

function isStatementBoundary(token: Node): boolean {
  return (
    token.type === ';' ||
    (token.type === '}' && ['block', 'switch_body'].includes(token.parent?.type ?? '')) ||
    ((token.type === ':' || token.type === ')') && (token.parent?.isError || token.parent?.type === 'switch_section'))
  );
}

function enclosingStatement(error: Node): Node {
  let statement = error;
  while (statement.parent && !['block', 'compilation_unit', 'switch_section'].includes(statement.parent.type)) {
    if (
      statement.parent.type.endsWith('_statement') &&
      [')', 'else', 'do', ':'].includes(statement.previousSibling?.type ?? '')
    )
      break;
    statement = statement.parent;
  }
  return statement;
}

export function leavesOf(node: Node): Node[] {
  const stack = [node];
  const leaves: Node[] = [];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current.childCount === 0) leaves.push(current);
    else for (const child of current.children.toReversed()) stack.push(child);
  }
  return leaves;
}
