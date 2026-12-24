import type { Node } from '@willbooster/web-tree-sitter';

import { numberSyntaxError } from './numberLiterals';

interface LegacySyntaxError {
  /** Where the construct starts, which may be earlier than the token at fault. */
  startIndex: number;
  row: number;
  message: string;
}

interface ParameterList {
  start: Node;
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
export function python2SyntaxError(root: Node, futureFeatures: readonly string[]): LegacySyntaxError | undefined {
  const tokens = leafTokens(root);
  // Under this feature `!=` is an error, so replacing `<>` with it would not help.
  const isFlufl = futureFeatures.includes('barry_as_FLUFL') || tokens.some((token) => token.text === 'barry_as_FLUFL');
  let depth = 0;
  let parameters: ParameterList | undefined;
  for (const [index, token] of tokens.entries()) {
    const previous = index > 0 ? tokens[index - 1] : undefined;
    const message = tokenError(tokens, index, depth, isFlufl);
    if (message) {
      const start = parameters?.depth === depth ? parameters.start.startIndex : constructStart(tokens, index);
      return { startIndex: start, row: token.startPosition.row, message };
    }
    if (token.type === '(' && parameters?.depth === depth && previous && [',', '(', 'lambda'].includes(previous.type)) {
      return {
        startIndex: parameters.start.startIndex,
        row: token.startPosition.row,
        message: 'Python 3 では、引数を ( ) で分解して受け取ることはできません。',
      };
    }
    if (OPENERS.has(token.type)) depth++;
    else if (CLOSERS.has(token.type)) depth--;
    parameters = parameterListAfter(token, depth, parameters);
  }
  return undefined;
}

/** The start of the attribute reference, definition, or import that a token names, or of the token itself. */
function constructStart(tokens: readonly Node[], index: number): number {
  let start = index;
  while (tokens[start - 1]?.type === '.' && start >= 2) start -= 2;
  if (start === index && index > 0 && NAME_PREDECESSORS.has(tokens[index - 1].type)) start--;
  return tokens[start].startIndex;
}

/** The parameter list being read after `token`, given the bracket depth after it. */
function parameterListAfter(token: Node, depth: number, current: ParameterList | undefined): ParameterList | undefined {
  if (token.type === 'lambda') return { start: token, depth };
  if (token.type === 'def') return { start: token, depth: depth + 1 };
  if (!current) return undefined;
  const isLambdaEnd = token.type === ':' && current.start.type === 'lambda' && current.depth === depth;
  const isClosed = CLOSERS.has(token.type) && depth < current.depth;
  return isLambdaEnd || isClosed ? undefined : current;
}

function tokenError(tokens: readonly Node[], index: number, depth: number, isFlufl: boolean): string | undefined {
  const token = tokens[index];
  const previous = index > 0 ? tokens[index - 1] : undefined;
  const next = tokens.at(index + 1);
  const { text } = token;
  if (
    STATEMENT_FUNCTIONS.has(text) &&
    startsStatement(token, previous, depth) &&
    next?.startPosition.row === token.startPosition.row &&
    (OPERAND_STARTS.has(next.type) || (next.type === 'not' && tokens.at(index + 2)?.type !== 'in'))
  )
    return `${text} は関数なので、${text}(...) のように ( ) を付けて呼び出してください。`;
  if (RESERVED_NAMES.has(text) && isUsedAsName(text, previous, next))
    return `${text} はキーワードなので、名前には使えません。`;
  if (text === '`') return 'バッククォート（`...`）は Python 3 では使えません。repr(...) を使ってください。';
  if (text === '<' && next?.text === '>' && next.startIndex === token.endIndex)
    return isFlufl
      ? 'from __future__ import barry_as_FLUFL は、この採点環境では使えません。'
      : '演算子 <> は Python 3 では使えません。!= を使ってください。';
  if (token.type === 'integer' && next && next.startIndex === token.endIndex && /^[lL]$/.test(next.text))
    return numberSyntaxError(text + next.text);
  return undefined;
}

function startsStatement(token: Node, previous: Node | undefined, depth: number): boolean {
  if (depth > 0) return false;
  return !previous || previous.endPosition.row < token.startPosition.row || [';', ':'].includes(previous.type);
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
      node.type !== 'string_content'
    )
      tokens.push(node);
  };
  visit(root);
  return tokens;
}
