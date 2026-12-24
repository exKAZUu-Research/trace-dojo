import type { Node } from '@willbooster/web-tree-sitter';

import { numberSyntaxError } from './numberLiterals';

export interface LegacySyntaxError {
  startIndex: number;
  row: number;
  message: string;
  isInequality: boolean;
  /** The source with every such construct replaced by valid code of the same length, to find the unrelated errors. */
  repaired: string;
}

interface Construct {
  token: Node;
  message: string;
  replacements: { token: Node; text: string }[];
}

interface ParameterList {
  isLambda: boolean;
  /** The bracket depth of its parameters. */
  depth: number;
}

const STATEMENT_FUNCTIONS = new Set(['print', 'exec']);
/** The tokens that start an expression and cannot follow a name, so that `print` before one is a Python 2 statement. */
const OPERAND_STARTS = new Set([
  'identifier',
  'string_start',
  'integer',
  'float',
  'true',
  'false',
  'none',
  'lambda',
  'await',
  '{',
  '~',
]);
const RESERVED_NAMES = new Set(['async', 'await']);
const NAME_PREDECESSORS = new Set(['.', 'def', 'class', 'import', 'as', 'for']);
/** The tokens that cannot start the operand that `await` needs. */
const AWAIT_NAME_FOLLOWERS = new Set(['=', ',', ':', ';', '.', ')', ']', '}']);
const ASYNC_FOLLOWERS = new Set(['def', 'for', 'with']);
const OPENERS = new Set(['(', '[', '{']);
const CLOSERS = new Set([')', ']', '}']);

/** The first Python 2 construct, or keyword used as a name, in a program that has a syntax error. */
export function python2SyntaxError(root: Node, source: string): LegacySyntaxError | undefined {
  const constructs = findConstructs(leafTokens(root), joinedLines(root, source));
  if (constructs.length === 0) return undefined;
  const { token, message } = constructs[0];
  let repaired = '';
  let copied = 0;
  for (const { token: replaced, text } of constructs.flatMap(({ replacements }) => replacements)) {
    if (replaced.startIndex < copied) continue;
    repaired += source.slice(copied, replaced.startIndex) + text;
    copied = replaced.endIndex;
  }
  return {
    startIndex: token.startIndex,
    row: token.startPosition.row,
    message,
    isInequality: token.text === '<',
    repaired: repaired + source.slice(copied),
  };
}

function findConstructs(tokens: readonly Node[], joined: string): Construct[] {
  const constructs: Construct[] = [];
  let depth = 0;
  let parameters: ParameterList | undefined;
  let quotes = 0;
  for (const [index, token] of tokens.entries()) {
    const construct =
      token.text === '`'
        ? {
            token,
            message: 'バッククォート（`...`）は Python 3 では使えません。repr(...) を使ってください。',
            replacements: [{ token, text: quotes++ % 2 === 0 ? '(' : ')' }],
          }
        : parameters?.depth === depth && opensParameter(tokens, index)
          ? tupleParameter(tokens, index)
          : tokenConstruct(tokens, index, depth, joined);
    if (construct) constructs.push(construct);
    if (OPENERS.has(token.type)) depth++;
    else if (CLOSERS.has(token.type)) depth--;
    parameters = parameterListAfter(token, depth, parameters);
  }
  return constructs;
}

function opensParameter(tokens: readonly Node[], index: number): boolean {
  return tokens[index].type === '(' && index > 0 && [',', '(', 'lambda'].includes(tokens[index - 1].type);
}

function tupleParameter(tokens: readonly Node[], index: number): Construct {
  return {
    token: tokens[index],
    message: 'Python 3 では、引数を ( ) で分解して受け取ることはできません。',
    replacements: groupParentheses(tokens, index).map((token) => ({ token, text: ' ' })),
  };
}

/** The parentheses from the opening one at `start` to the one that closes it. */
function groupParentheses(tokens: readonly Node[], start: number): Node[] {
  const parentheses: Node[] = [];
  let depth = 0;
  for (const token of tokens.slice(start)) {
    if (token.type !== '(' && token.type !== ')') continue;
    parentheses.push(token);
    depth += token.type === '(' ? 1 : -1;
    if (depth === 0) break;
  }
  return parentheses;
}

/** The parameter list being read after `token`, given the bracket depth after it. */
function parameterListAfter(token: Node, depth: number, current: ParameterList | undefined): ParameterList | undefined {
  if (token.type === 'lambda') return { isLambda: true, depth };
  if (token.type === 'def') return { isLambda: false, depth: depth + 1 };
  if (!current) return undefined;
  const isLambdaEnd = token.type === ':' && current.isLambda && current.depth === depth;
  const isClosed = CLOSERS.has(token.type) && depth < current.depth;
  return isLambdaEnd || isClosed ? undefined : current;
}

function tokenConstruct(tokens: readonly Node[], index: number, depth: number, joined: string): Construct | undefined {
  const token = tokens[index];
  const previous = index > 0 ? tokens[index - 1] : undefined;
  const next = tokens.at(index + 1);
  const { text } = token;
  if (
    STATEMENT_FUNCTIONS.has(text) &&
    startsStatement(token, previous, depth, joined) &&
    next &&
    isOnSameLine(token, next, joined) &&
    (OPERAND_STARTS.has(next.type) || (next.type === 'not' && tokens.at(index + 2)?.type !== 'in'))
  )
    return {
      token,
      message: `${text} は関数なので、${text}(...) のように ( ) を付けて呼び出してください。`,
      replacements: [{ token, text: `${text.slice(0, -1)},` }],
    };
  if (RESERVED_NAMES.has(text) && isUsedAsName(text, previous, next))
    return {
      token,
      message: `${text} はキーワードなので、名前には使えません。`,
      replacements: [{ token, text: text.toUpperCase() }],
    };
  if (!next || next.startIndex !== token.endIndex) return undefined;
  if (text === '<' && next.text === '>')
    return {
      token,
      message: '演算子 <> は Python 3 では使えません。!= を使ってください。',
      replacements: [
        { token, text: '!' },
        { token: next, text: '=' },
      ],
    };
  const numberError = token.type === 'integer' && /^[lL]$/.test(next.text) ? numberSyntaxError(text + next.text) : '';
  return numberError ? { token, message: numberError, replacements: [{ token: next, text: '0' }] } : undefined;
}

function startsStatement(token: Node, previous: Node | undefined, depth: number, joined: string): boolean {
  if (depth > 0) return false;
  return !previous || !isOnSameLine(previous, token, joined) || [';', ':'].includes(previous.type);
}

/** Whether no line ends between two tokens of a source from `joinedLines`. */
function isOnSameLine(before: Node, after: Node, joined: string): boolean {
  return !/[\r\n]/.test(joined.slice(before.endIndex, after.startIndex));
}

/** The source with spaces for the line breaks that a backslash continues. */
function joinedLines(root: Node, source: string): string {
  let joined = '';
  let copied = 0;
  for (const { startIndex, endIndex } of root.descendantsOfType('line_continuation')) {
    joined += source.slice(copied, startIndex) + ' '.repeat(endIndex - startIndex);
    copied = endIndex;
  }
  return joined + source.slice(copied);
}

function isUsedAsName(keyword: string, previous: Node | undefined, next: Node | undefined): boolean {
  if (!next || (previous && NAME_PREDECESSORS.has(previous.type))) return true;
  return keyword === 'async' ? !ASYNC_FOLLOWERS.has(next.type) : AWAIT_NAME_FOLLOWERS.has(next.type);
}

/** The tokens in source order, without comments, the insides of strings, and what error recovery inserts. */
function leafTokens(root: Node): Node[] {
  const tokens: Node[] = [];
  const visit = (node: Node): void => {
    if (node.childCount > 0) {
      for (const child of node.children) visit(child);
    } else if (
      node.endIndex > node.startIndex &&
      !node.isMissing &&
      node.type !== 'comment' &&
      node.type !== 'line_continuation' &&
      node.type !== 'string_content'
    )
      tokens.push(node);
  };
  visit(root);
  return tokens;
}
