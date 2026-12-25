import type { Node } from '@willbooster/web-tree-sitter';

import { clauseIndentationMessage } from './indentation';
import { fail, GrammarError } from './scopes';
import { lookupName } from './unicodeDatabase';

export function rowOf(node: Node): number {
  return node.startPosition.row;
}

/** The named children except extras: comments and backslash line continuations, which may appear anywhere. */
export function namedChildren(node: Node): Node[] {
  return node.namedChildren.filter((child) => !child.isExtra);
}

const GENERATOR_ARGUMENT_ERROR = 'ジェネレータ式を引数にするときは、それだけを書くか、( ) で囲んでください。';

export function argumentContainerError(node: Node): string | undefined {
  if (node.type === 'generator_expression') {
    // The parser folds a trailing comma into the generator's last clause.
    const last = namedChildren(node).at(-1);
    return last && hasToken(last, ',') ? GENERATOR_ARGUMENT_ERROR : undefined;
  }
  return children(node)[1]?.type === ',' ? '引数の前に「,」は書けません。' : undefined;
}

export class ArgumentOrder {
  private keyword = false;
  private doubleStar = false;

  accept(argument: Node, count: number): string | undefined {
    if (argument.type === 'generator_expression' && count > 1 && argument.child(0)?.type !== '(')
      return GENERATOR_ARGUMENT_ERROR;
    switch (argument.type) {
      case 'keyword_argument': {
        this.keyword = true;
        break;
      }
      case 'dictionary_splat': {
        this.doubleStar = true;
        break;
      }
      case 'list_splat': {
        if (this.doubleStar) return '* を付けた引数は、** を付けた引数より前に書いてください。';
        break;
      }
      default: {
        if (this.doubleStar) return '位置引数は、** を付けた引数より前に書いてください。';
        if (this.keyword) return '位置引数は、キーワード引数より前に書いてください。';
      }
    }
    return undefined;
  }
}

export function children(node: Node): Node[] {
  return node.children.filter((child) => !child.isExtra);
}

export function field(node: Node, name: string): Node {
  const child = node.childForFieldName(name);
  if (!child) throw new Error(`The ${node.type} node has no ${name}`);
  return child;
}

const CLAUSE_TYPES = new Set(['elif_clause', 'else_clause', 'except_clause', 'finally_clause']);

/**
 * Rejects a clause of a compound statement that the grammar accepts and CPython does not: one following the previous
 * body on its line, as in `if x: a(); else: b()`, and one indented deeper than its statement, which the grammar's
 * error recovery attaches by inserting a dedent that no node shows.
 */
export function checkClauseLines(node: Node): void {
  const all = children(node);
  for (const [index, clause] of all.entries()) {
    if (!CLAUSE_TYPES.has(clause.type)) continue;
    const previous = all[index - 1];
    const keyword = clause.text.split(/[\s:]/, 1)[0];
    if (previous.endPosition.row === clause.startPosition.row && previous.endPosition.column > 0) {
      fail(rowOf(clause), `${keyword} は、行の先頭に書いてください。`);
    }
    if (clause.startPosition.column !== node.startPosition.column) {
      fail(rowOf(clause), clauseIndentationMessage(keyword));
    }
  }
}

export function hasToken(node: Node, token: string): boolean {
  return node.children.some((child) => child.type === token);
}

/** Rejects a construct this grader does not support, naming it for learners. */
export function unsupported(node: Node | number, feature: string): never {
  return fail(
    typeof node === 'number' ? node : rowOf(node),
    `${feature}${/[!-~]$/.test(feature) ? ' ' : ''}は、この採点環境では使えません。`
  );
}

/** Decodes the escape sequences of a string literal's text, as a non-raw literal does. */
export function decodeEscapes(text: string, string: Node): string {
  let result = '';
  let index = 0;
  while (index < text.length) {
    if (text[index] !== '\\' || index + 1 >= text.length) {
      result += text[index++];
      continue;
    }
    const [decoded, end] = decodeEscape(text, index + 1, string);
    result += decoded;
    index = end;
  }
  return result;
}

/** Decodes the escape sequence whose character after the backslash is at `start`, returning it and the index after it. */
function decodeEscape(text: string, start: number, string: Node): [string, number] {
  const next = text[start];
  const simple = SIMPLE_ESCAPES[next];
  if (simple !== undefined) return [simple, start + 1];
  if (next === '\n') return ['', start + 1];
  if (next === '\r') return ['', text[start + 1] === '\n' ? start + 2 : start + 1];
  if (/[0-7]/.test(next)) {
    const digits = /^[0-7]{1,3}/.exec(text.slice(start))?.[0] ?? next;
    return [String.fromCodePoint(Number.parseInt(digits, 8)), start + digits.length];
  }
  const hexLength = HEX_ESCAPE_LENGTHS[next];
  if (hexLength !== undefined) return [decodeHexEscape(text, start, hexLength, string), start + 1 + hexLength];
  if (next === 'N') return decodeNamedEscape(text, start, string);
  // An unknown escape keeps its backslash, which Python only warns about.
  return [`\\${next}`, start + 1];
}

/** Decodes `\N{name}`, whose name may be a character's name or alias in any letter case. */
function decodeNamedEscape(text: string, start: number, string: Node): [string, number] {
  const end = text.indexOf('}', start);
  const name = text.slice(start + 2, end);
  if (text[start + 1] !== '{' || end === -1 || name === '') {
    // oxlint-disable-next-line unicorn/prefer-string-raw -- Bun's transpiler escapes non-ASCII characters in a raw template.
    failEscape(string, '文字列の中の \\N の後には、{文字の名前} を書いてください。');
  }
  const point = lookupName(name, false);
  if (typeof point !== 'number')
    failEscape(string, `文字列の中の \\N{${name}} は、Unicode の文字の名前ではありません。`);
  return [String.fromCodePoint(point), end + 1];
}

function decodeHexEscape(text: string, start: number, hexLength: number, string: Node): string {
  const next = text[start];
  const digits = text.slice(start + 1, start + 1 + hexLength);
  if (!new RegExp(`^[0-9a-fA-F]{${hexLength}}$`).test(digits)) {
    failEscape(string, `文字列の中の \\${next} の後には、16進数を${hexLength}桁書いてください。`);
  }
  const codePoint = Number.parseInt(digits, 16);
  if (codePoint > 0x10_ff_ff) failEscape(string, `文字列の中の \\${next}${digits} は、文字の範囲を超えています。`);
  return String.fromCodePoint(codePoint);
}

/** Python decodes a string only after parsing all of it, so errors in its interpolations come first. */
function failEscape(string: Node, message: string): never {
  GrammarError.at(string, message, string.endIndex - 1);
}

/** The bytes of a bytes literal's ASCII text, decoding its escape sequences unless the literal is raw. */
export function decodeBytesEscapes(text: string, string: Node, isRaw: boolean): Uint8Array {
  const bytes: number[] = [];
  let index = 0;
  while (index < text.length) {
    if (isRaw || text[index] !== '\\' || index + 1 >= text.length) {
      bytes.push(text.codePointAt(index++) as number);
      continue;
    }
    const next = text[index + 1];
    if (next === 'x') {
      const digits = text.slice(index + 2, index + 4);
      if (!/^[0-9a-fA-F]{2}$/.test(digits)) {
        // oxlint-disable-next-line unicorn/prefer-string-raw -- Bun's transpiler escapes non-ASCII characters in a raw template.
        failEscape(string, 'bytes の中の \\x の後には、16進数を2桁書いてください。');
      }
      bytes.push(Number.parseInt(digits, 16));
      index += 4;
    } else if (next === 'N' || next === 'u' || next === 'U') {
      bytes.push(0x5c);
      index++;
    } else {
      const [decoded, end] = decodeEscape(text, index + 1, string);
      for (const char of decoded) bytes.push((char.codePointAt(0) as number) & 0xff);
      index = end;
    }
  }
  return Uint8Array.from(bytes);
}

const HEX_ESCAPE_LENGTHS: Record<string, number> = { x: 2, u: 4, U: 8 };

const SIMPLE_ESCAPES: Record<string, string> = {
  '\\': '\\',
  "'": "'",
  '"': '"',
  a: '\u0007',
  b: '\b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
  v: '\v',
};
