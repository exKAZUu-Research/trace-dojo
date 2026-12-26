import type { Node } from '@willbooster/web-tree-sitter';

import { numberSyntaxError } from './numberLiterals';

/** A construct of Python 2, or a keyword used as a name, which may be the cause of a syntax error. */
export interface Python2Candidate {
  token: Node;
  /** Where the next `;` is. */
  separatorIndex: number | undefined;
  message: string;
  /** Whether the node that a repair makes of the construct is where the construct can be. */
  isInPlace?: (repaired: Node) => boolean;
  /** What makes this construct valid code of the same length. */
  replacements: Replacement[];
}

type UnplacedCandidate = Pick<Python2Candidate, 'message' | 'isInPlace' | 'replacements'>;

interface Replacement {
  token: Pick<Node, 'startIndex' | 'endIndex'>;
  text: string;
}

/**
 * The candidates in a range of the source, in source order. Only parsing the repaired source tells whether one is an
 * error, as `print` can be a name.
 */
export function python2Candidates(
  root: Node,
  start: number,
  end: number,
  lineStarts: ReadonlySet<number>
): Python2Candidate[] {
  const tokens = leafTokens(root, start, end);
  // Recovery can end the range in the middle of a statement's line.
  const separators = leafTokens(root, start, root.endIndex)
    .filter((token) => token.type === ';')
    .map((token) => token.startIndex);
  const quotes = tokens.filter((token) => token.text === '`');
  const parameterTuples = findParameterTuples(tokens);
  const closingQuotes = new Map<Node, Node | undefined>();
  for (let index = 0; index < quotes.length; index += 2) closingQuotes.set(quotes[index], quotes.at(index + 1));
  return tokens.flatMap((token, index) => {
    if (isKeywordUse(tokens, index, lineStarts, closingQuotes)) return [];
    const candidate = candidateAt(tokens, index, closingQuotes, parameterTuples);
    if (!candidate) return [];
    return [
      {
        token,
        separatorIndex: separators.find((separator) => separator > token.startIndex),
        ...candidate,
      },
    ];
  });
}

/** The source with some candidates, given in source order, replaced by valid code of the same length. */
export function repairedSource(source: string, candidates: readonly Python2Candidate[]): string {
  const replacements = candidates
    .flatMap((candidate) => candidate.replacements)
    .toSorted((a, b) => a.token.startIndex - b.token.startIndex);
  let result = '';
  let copied = 0;
  for (const { token, text } of replacements) {
    // The replacement of a tuple covers the constructs in it.
    if (token.startIndex < copied) continue;
    if (token.endIndex > source.length) break;
    result += source.slice(copied, token.startIndex) + text;
    copied = token.endIndex;
  }
  return result + source.slice(copied);
}

export const INEQUALITY_ERROR = '演算子 <> は Python 3 では使えません。!= を使ってください。';

function candidateAt(
  tokens: readonly Node[],
  index: number,
  closingQuotes: ReadonlyMap<Node, Node | undefined>,
  parameterTuples: ReadonlySet<Node>
): UnplacedCandidate | undefined {
  const token = tokens[index];
  const next = tokens.at(index + 1);
  const { text } = token;
  switch (text) {
    case 'print':
    case 'exec': {
      return {
        message: `${text} は関数なので、${text}(...) のように ( ) を付けて呼び出してください。`,
        isInPlace: ({ parent, startIndex }) =>
          parent?.type === 'expression_list' &&
          parent.parent?.type === 'expression_statement' &&
          parent.startIndex === startIndex,
        replacements: [{ token, text: `${text.slice(0, -1)},` }],
      };
    }
    case 'async':
    case 'await': {
      return {
        message: `${text} はキーワードなので、名前には使えません。`,
        replacements: [{ token, text: text.toUpperCase() }],
      };
    }
    case '`': {
      const closing = closingQuotes.get(token);
      if (!closing) return undefined;
      return {
        message: 'バッククォート（`...`）は Python 3 では使えません。repr(...) を使ってください。',
        // Unlike parentheses, braces cannot be the arguments of a `print` before them.
        replacements: [
          { token, text: '{' },
          { token: closing, text: '}' },
        ],
      };
    }
    case '(': {
      return parameterTuples.has(token) ? tupleParameterAt(tokens, index) : undefined;
    }
  }
  if (next?.startIndex !== token.endIndex) return undefined;
  if (text === '<' && next.text === '>')
    return {
      message: INEQUALITY_ERROR,
      replacements: [
        { token, text: '!' },
        { token: next, text: '=' },
      ],
    };
  const numberError = token.type === 'integer' && /^[lL]$/.test(next.text) && numberSyntaxError(text + next.text);
  if (!numberError) return undefined;
  return {
    message: numberError,
    replacements: [
      { token, text: '1'.repeat(text.length) },
      { token: next, text: '1' },
    ],
  };
}

const OPERAND_START = /^(?!(?:and|as|else|for|if|import|in|is|not|or)$)[\p{L}\p{N}_"'([{`]/u;

/** Whether a token is an `async` or `await` that is used as the keyword it is, not as a name. */
function isKeywordUse(
  tokens: readonly Node[],
  index: number,
  lineStarts: ReadonlySet<number>,
  closingQuotes: ReadonlyMap<Node, Node | undefined>
): boolean {
  const { text } = tokens[index];
  const next = tokens.at(index + 1);
  if (!next || lineStarts.has(next.startIndex)) return false;
  if (next.text === '`' && !closingQuotes.has(next)) return false;
  if (text === 'async') return ['def', 'for', 'with'].includes(next.text);
  const isNamePosition = index > 0 && ['.', 'class', 'def'].includes(tokens[index - 1].text);
  return text === 'await' && !isNamePosition && OPERAND_START.test(next.text);
}

type BracketContext = 'lambda' | 'parameters' | 'other';

/** The opening parentheses of the tuples, also nested ones, that are parameters of a `def` or `lambda`. */
function findParameterTuples(tokens: readonly Node[]): Set<Node> {
  const tuples = new Set<Node>();
  const open: BracketContext[] = [];
  for (const [index, token] of tokens.entries()) {
    const context = contextOpenedAt(tokens, index, open.at(-1) ?? 'other');
    if (context === 'parameters' && tokens[index - 1].type !== 'identifier') tuples.add(token);
    if (context) open.push(context);
    else if (token.type === ':' && open.at(-1) === 'lambda') open.pop();
    else if (/^[)\]}]$/.test(token.type))
      open.length = Math.max(
        open.findLastIndex((other) => other !== 'lambda'),
        0
      );
  }
  return tuples;
}

function contextOpenedAt(tokens: readonly Node[], index: number, outer: BracketContext): BracketContext | undefined {
  const { type } = tokens[index];
  if (type === 'lambda') return 'lambda';
  if (type === '[' || type === '{') return 'other';
  if (type !== '(') return undefined;
  const isTuple = outer !== 'other' && index > 0 && ['(', ',', 'lambda'].includes(tokens[index - 1].type);
  return isTuple || (index > 1 && tokens[index - 2].text === 'def') ? 'parameters' : 'other';
}

function tupleParameterAt(tokens: readonly Node[], index: number): UnplacedCandidate | undefined {
  const token = tokens[index];
  const endIndex = parameterTupleEnd(tokens, index);
  if (endIndex === undefined) return undefined;
  return {
    message: 'Python 3 では、引数を ( ) で分解して受け取ることはできません。',
    // One name for the whole tuple also removes its line breaks, which only its parentheses allow.
    replacements: [
      {
        token: { startIndex: token.startIndex, endIndex },
        text: '_'.padEnd(endIndex - token.startIndex),
      },
    ],
  };
}

/** Python 2 also allows the later keywords as names. */
const PARAMETER_TUPLE_TOKENS = new Set(['identifier', 'async', 'await', ',']);

/** The end of the tuple that opens at a token, if it holds only names and tuples of names. */
function parameterTupleEnd(tokens: readonly Node[], start: number): number | undefined {
  let depth = 0;
  for (let index = start; index < tokens.length; index++) {
    const { type, endIndex } = tokens[index];
    if (type === '(') depth++;
    else if (type === ')') depth--;
    else if (!PARAMETER_TUPLE_TOKENS.has(type)) return undefined;
    if (depth === 0) return endIndex;
  }
  return undefined;
}

export function hasClosedBrackets(root: Node, { start, end }: { start: number; end: number }): boolean {
  let depth = 0;
  for (const { type } of leafTokens(root, start, end)) {
    if (type === '(' || type === '[' || type === '{') depth++;
    else if (type === ')' || type === ']' || type === '}') depth--;
  }
  return depth <= 0;
}

/** The tokens in a range in source order, without comments, the insides of strings, and what error recovery inserts. */
export function leafTokens(root: Node, start: number, end: number): Node[] {
  const tokens: Node[] = [];
  // Code can be nested more deeply than the host's stack allows a recursive visit.
  const pending = [root];
  for (let node = pending.pop(); node; node = pending.pop()) {
    if (node.endIndex <= start || node.startIndex >= end) continue;
    if (node.childCount > 0) {
      // A list can have more elements than a call can have arguments.
      for (const child of node.children.toReversed()) pending.push(child);
    } else if (
      node.endIndex > node.startIndex &&
      node.type !== 'comment' &&
      node.type !== 'line_continuation' &&
      node.type !== 'string_content'
    )
      tokens.push(node);
  }
  return tokens;
}
