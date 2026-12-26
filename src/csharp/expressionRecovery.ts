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
  source: string,
  previous?: ReadonlySet<number>
): { text: string; inserted: Set<number> } | undefined {
  if (!root.hasError) return undefined;
  if (previous) return parsedGroups(root, source, previous);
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
  const argumentsByStart = recoveredArguments(candidates, source);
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

// A malformed call can swallow a later declaration. Only trust a retry that parsed the inserted groups.
function parsedGroups(
  root: Node,
  text: string,
  inserted: ReadonlySet<number>
): { text: string; inserted: Set<number> } | undefined {
  const matched = new Set<number>();
  for (const group of root.descendantsOfType('parenthesized_expression')) {
    if (group.hasError || !inserted.has(group.startIndex) || !inserted.has(group.endIndex - 1)) continue;
    matched.add(group.startIndex);
    matched.add(group.endIndex - 1);
  }
  if (matched.size === inserted.size) return undefined;
  let filtered = '';
  let start = 0;
  const retained = new Set<number>();
  for (const position of inserted) {
    if (matched.has(position)) {
      retained.add(filtered.length + position - start);
      continue;
    }
    filtered += text.slice(start, position);
    start = position + 1;
  }
  return { text: filtered + text.slice(start), inserted: retained };
}

interface Delimiter {
  close: string;
  recovering: boolean;
  start?: number;
}

function recoveredArguments(candidates: Node[], source: string): Map<number, RecoveredRange> {
  const statements = new Map<number, Node>();
  const targets = new Set<number>();
  for (const node of candidates) {
    if (node.isError || !/^\s*(?:[+*/%&|^-]|<<|>>>?|\?\?)?=(?!=|>)/u.test(source.slice(node.endIndex))) continue;
    targets.add(node.startIndex);
    const statement = enclosingStatement(node);
    statements.set(statement.id, statement);
  }
  const ranges = new Map<number, RecoveredRange>();
  for (const statement of statements.values()) {
    for (const range of statementArguments(statement, targets)) ranges.set(range.start, range);
  }
  return ranges;
}

function statementArguments(statement: Node, targets: Set<number>): RecoveredRange[] {
  const ranges: RecoveredRange[] = [];
  // Recovery can swallow later arguments. Match each target to the next source delimiter at its call depth.
  const stack: Delimiter[] = [];
  let confirmed = 0;
  let previous = '';
  for (const token of leavesOf(statement)) {
    if (!isSourceToken(token)) continue;
    const call = stack.at(-1);
    if (
      call?.recovering &&
      targets.has(token.startIndex) &&
      /^(?:[+*/%&|^-]|<<|>>>?|\?\?|&&|\|\||[<>]=?|[!=]=)$/u.test(previous)
    )
      call.start ??= token.startIndex;
    if (call?.start !== undefined && endsArgument(token)) {
      ranges.push({ start: call.start, end: token.startIndex });
      call.start = undefined;
    }
    if (!matchDelimiter(stack, token)) break;
    if (token.type === ')' && !stack.some((frame) => frame.recovering)) confirmed = ranges.length;
    previous = token.type;
  }
  // With an unclosed call, even a later declaration can supply a false argument separator.
  return ranges.slice(0, confirmed);
}

function endsArgument(token: Node): boolean {
  return token.type === ')' || (token.type === ',' && token.parent?.type !== 'type_argument_list');
}

const closingTokens = new Map([
  ['(', ')'],
  ['[', ']'],
  ['{', '}'],
]);

function matchDelimiter(stack: Delimiter[], token: Node): boolean {
  const close = closingTokens.get(token.type);
  if (close) {
    const parent = token.parent;
    stack.push({ close, recovering: parent?.type === 'argument_list' && parent.hasError });
  } else if ([')', ']', '}'].includes(token.type)) return stack.pop()?.close === token.type;
  else if (token.type === ';' && stack.at(-1)?.recovering) return false;
  return true;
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
