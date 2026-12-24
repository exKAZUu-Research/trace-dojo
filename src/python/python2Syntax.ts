import type { Node } from '@willbooster/web-tree-sitter';

import { numberSyntaxError } from './numberLiterals';

/** A construct of Python 2, or a keyword used as a name, which may be the cause of a syntax error. */
export interface Python2Candidate {
  token: Node;
  next: Node | undefined;
  message: string;
  /** The syntax node that must hold the repaired construct directly, when a repair elsewhere would mean another error. */
  parent?: RegExp;
  /** What makes this construct valid code of the same length. */
  replacements: Replacement[];
}

interface Replacement {
  token: Node;
  text: string;
}

/**
 * The candidates in adjacent statements, in source order. Only parsing the repaired source tells whether one is an
 * error, as `print` can be a name.
 */
export function python2Candidates(statements: readonly Node[]): Python2Candidate[] {
  const tokens = statements.flatMap(leafTokens);
  return tokens.flatMap((token, index) => {
    const candidate = candidateAt(tokens, index);
    return candidate ? [{ token, next: tokens.at(index + 1), ...candidate }] : [];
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
    // The parentheses of nested tuples are in the replacements of each.
    if (token.startIndex < copied) continue;
    result += source.slice(copied, token.startIndex) + text;
    copied = token.endIndex;
  }
  return result + source.slice(copied);
}

export const TUPLE_PARAMETER_ERROR = 'Python 3 では、引数を ( ) で分解して受け取ることはできません。';
export const INEQUALITY_ERROR = '演算子 <> は Python 3 では使えません。!= を使ってください。';

function candidateAt(
  tokens: readonly Node[],
  index: number
): Pick<Python2Candidate, 'message' | 'parent' | 'replacements'> | undefined {
  const token = tokens[index];
  const next = tokens.at(index + 1);
  const { text } = token;
  switch (text) {
    case 'print':
    case 'exec': {
      return {
        message: `${text} は関数なので、${text}(...) のように ( ) を付けて呼び出してください。`,
        parent: /^expression_statement$/,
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
      const isClosing = tokens.slice(0, index).filter((other) => other.text === '`').length % 2 === 1;
      const closing = tokens.slice(index + 1).find((other) => other.text === '`');
      if (isClosing || !closing) return undefined;
      return {
        message: 'バッククォート（`...`）は Python 3 では使えません。repr(...) を使ってください。',
        replacements: [
          { token, text: '(' },
          { token: closing, text: ')' },
        ],
      };
    }
    case '(': {
      if (index === 0 || !['(', ',', 'lambda'].includes(tokens[index - 1].type)) return undefined;
      return {
        message: TUPLE_PARAMETER_ERROR,
        parent: /parameters$/,
        replacements: groupParentheses(tokens, index).map((parenthesis) => ({ token: parenthesis, text: ' ' })),
      };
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

/** The tokens in source order, without comments, the insides of strings, and what error recovery inserts. */
function leafTokens(root: Node): Node[] {
  const tokens: Node[] = [];
  const visit = (node: Node): void => {
    if (node.childCount > 0) {
      for (const child of node.children) visit(child);
    } else if (
      node.endIndex > node.startIndex &&
      node.type !== 'comment' &&
      node.type !== 'line_continuation' &&
      node.type !== 'string_content'
    )
      tokens.push(node);
  };
  visit(root);
  return tokens;
}
