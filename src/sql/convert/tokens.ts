import type { Node } from '@willbooster/web-tree-sitter';

import type { Span } from '../ast';
import { SqlSyntaxError } from './syntaxError';

/**
 * Reads a node's children as a sequence of tokens and nodes. The four grammars spell the same construct as named nodes
 * in one and as bare keywords in another, so converters match keywords whichever way the grammar spelled them.
 */
export class TokenCursor {
  private position = 0;

  constructor(
    readonly parent: Node,
    readonly items: readonly Node[]
  ) {}

  static of(parent: Node, flatten: ReadonlySet<string> = EMPTY): TokenCursor {
    return new TokenCursor(parent, flattenChildren(parent, flatten));
  }

  get done(): boolean {
    return this.position >= this.items.length;
  }

  peek(offset = 0): Node | undefined {
    return this.items[this.position + offset];
  }

  next(): Node {
    const node = this.items[this.position];
    if (!node) throw this.unexpectedEnd();
    this.position++;
    return node;
  }

  /** Whether the next tokens are `words`, without consuming them. */
  isKeyword(...words: string[]): boolean {
    return words.every((word, index) => {
      const node = this.peek(index);
      return node !== undefined && isWord(node, word);
    });
  }

  acceptKeyword(...words: string[]): boolean {
    if (!this.isKeyword(...words)) return false;
    this.position += words.length;
    return true;
  }

  /** Accepts the first of `alternatives` that the next token is, returning it in upper case. */
  acceptOneOf(...alternatives: string[]): string | undefined {
    for (const word of alternatives) if (this.acceptKeyword(word)) return word;
    return undefined;
  }

  expectKeyword(...words: string[]): void {
    for (const word of words) {
      const node = this.peek();
      if (!node) throw this.unexpectedEnd(word);
      if (!isWord(node, word)) throw unexpected(node);
      this.position++;
    }
  }

  acceptType(...types: string[]): Node | undefined {
    const node = this.peek();
    if (node && types.includes(node.type)) {
      this.position++;
      return node;
    }
    return undefined;
  }

  expectType(...types: string[]): Node {
    const node = this.peek();
    if (!node) throw this.unexpectedEnd();
    if (!types.includes(node.type)) throw unexpected(node);
    this.position++;
    return node;
  }

  /** Accepts the next node when it is named. */
  acceptNamed(): Node | undefined {
    const node = this.peek();
    if (node?.isNamed) {
      this.position++;
      return node;
    }
    return undefined;
  }

  expectNamed(): Node {
    const node = this.acceptNamed();
    if (node) return node;
    const next = this.peek();
    throw next ? unexpected(next) : this.unexpectedEnd();
  }

  /** Rejects whatever is left, which a converter did not expect. */
  expectEnd(): void {
    const node = this.peek();
    if (node) throw unexpected(node);
  }

  private unexpectedEnd(expected?: string): SqlSyntaxError {
    return new SqlSyntaxError(
      expected ? `「${expected}」が足りません。` : '書き方に誤りがあります。',
      spanOf(this.parent)
    );
  }
}

const EMPTY: ReadonlySet<string> = new Set();

/** The children of `node` that are not comments, with the children of nodes of the `flatten` types in their place. */
export function flattenChildren(node: Node, flatten: ReadonlySet<string> = EMPTY): Node[] {
  const result: Node[] = [];
  for (const child of node.children) {
    if (child.type === 'comment') continue;
    if (flatten.has(child.type)) result.push(...flattenChildren(child, flatten));
    else result.push(child);
  }
  return result;
}

/** The named children of `node` other than comments. */
export function namedChildren(node: Node): Node[] {
  return node.namedChildren.filter((child) => child.type !== 'comment');
}

/** Whether `node` is the keyword `word`, which grammars spell as an anonymous token or as an identifier. */
export function isWord(node: Node, word: string): boolean {
  if (!node.isNamed) return node.type.toUpperCase() === word;
  return (node.type === 'identifier' || node.type === 'keyword') && node.text.toUpperCase() === word;
}

export function spanOf(node: Node): Span {
  return { start: node.startIndex, end: node.endIndex };
}

export function unexpected(node: Node): SqlSyntaxError {
  const text = node.text.length > 30 ? `${node.text.slice(0, 30)}…` : node.text;
  return new SqlSyntaxError(`「${text}」は、この採点環境では使えません。`, spanOf(node));
}

/** The number of a type's argument, such as the length of `VARCHAR(10)`, which must be a whole number. */
export function typeArgument(node: Node): number {
  if (!/^\d+$/.test(node.text))
    throw new SqlSyntaxError(`型の引数「${node.text}」には整数を書いてください。`, spanOf(node));
  return Number(node.text);
}
