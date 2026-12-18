import type { CreateSequenceStatement, Expression, Identifier } from '../ast';
import type { SyntaxConverter, SyntaxNode } from '../convert/converter';
import { spanOf, TokenCursor, unexpected } from '../convert/tokens';

export const NEXT_VALUE = 'NEXTVAL';
export const CURRENT_VALUE = 'CURRVAL';

/**
 * `CREATE SEQUENCE name [START [WITH] n] [INCREMENT [BY] n]`, whose options the grammar reads as words. Without `START`,
 * a descending sequence starts at its default `MAXVALUE`, -1.
 */
export function createSequence(node: SyntaxNode, c: SyntaxConverter): CreateSequenceStatement {
  const cursor = TokenCursor.of(node);
  cursor.expectKeyword('CREATE', 'SEQUENCE');
  const statement: CreateSequenceStatement = {
    kind: 'createSequence',
    name: c.objectName(cursor.expectType('qualified_name')),
    first: undefined,
    increment: undefined,
    ...spanOf(node),
  };
  while (!cursor.done && !cursor.isKeyword(';')) {
    if (cursor.acceptKeyword('START')) {
      cursor.acceptKeyword('WITH');
      statement.first = sequenceNumber(cursor);
    } else if (cursor.acceptKeyword('INCREMENT')) {
      cursor.acceptKeyword('BY');
      statement.increment = sequenceNumber(cursor);
    } else {
      throw unexpected(cursor.next());
    }
  }
  if (statement.first === undefined && statement.increment !== undefined && statement.increment < 0n) {
    statement.first = -1n;
  }
  return statement;
}

function sequenceNumber(cursor: TokenCursor): bigint {
  const negative = cursor.acceptKeyword('-');
  const number = cursor.expectType('numeric_literal');
  if (!/^-?\d+$/.test(number.text)) throw unexpected(number);
  return negative ? -BigInt(number.text) : BigInt(number.text);
}

/**
 * The arguments of `nextval('name')` and `currval('name')`, which name their sequence in a string literal: the
 * sequence's key and name, as the common sequence functions take them.
 */
export function sequenceArguments(argumentList: SyntaxNode, items: SyntaxNode[], c: SyntaxConverter): Expression[] {
  const [literal] = items;
  if (items.length !== 1 || literal.type !== 'string_literal') throw unexpected(argumentList);
  const sequence = sequenceIdentifier(c.stringLiteral(literal), literal);
  const { semantics } = c.dialect;
  const name = semantics.identifierName(sequence);
  const span = spanOf(literal);
  return [
    { kind: 'literal', value: semantics.identifierKey(name), ...span },
    { kind: 'literal', value: name, ...span },
  ];
}

/** The sequence that a string literal names as PostgreSQL reads a name: folded unless double-quoted. */
function sequenceIdentifier(text: string, literal: SyntaxNode): Identifier {
  const quoted = /^"((?:[^"]|"")+)"$/.exec(text);
  if (quoted) return { text: quoted[1].replaceAll('""', '"'), quoted: true, ...spanOf(literal) };
  if (/^[A-Za-z_][\w$]*$/.test(text)) return { text, quoted: false, ...spanOf(literal) };
  throw unexpected(literal);
}
