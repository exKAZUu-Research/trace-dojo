import type { Node } from '@willbooster/web-tree-sitter';

import type { Identifier, TransactionStatement } from '../ast';
import { flattenChildren, spanOf, TokenCursor, unexpected } from './tokens';

/**
 * Converts the statements that control transactions. MySQL's and Oracle's grammars read them as a generic statement of
 * words, so this reads the words whichever node holds them.
 */
// code-gauge-allow functionNcss -- One case per transaction statement, read from words because two grammars parse them as generic statements.
export function transactionStatement(node: Node): TransactionStatement {
  const cursor = new TokenCursor(node, flattenChildren(node));
  const span = spanOf(node);
  let statement: TransactionStatement;
  if (cursor.acceptKeyword('BEGIN') || cursor.acceptKeyword('START', 'TRANSACTION')) {
    if (cursor.isKeyword('TRANSACTION') || cursor.isKeyword('WORK')) cursor.next();
    statement = { kind: 'begin', ...span };
  } else if (cursor.acceptKeyword('COMMIT')) {
    cursor.acceptOneOf('WORK', 'TRANSACTION');
    statement = { kind: 'commit', ...span };
  } else if (cursor.acceptKeyword('ROLLBACK')) {
    cursor.acceptOneOf('WORK', 'TRANSACTION');
    let savepoint: Identifier | undefined;
    if (cursor.acceptKeyword('TO')) {
      cursor.acceptKeyword('SAVEPOINT');
      savepoint = name(cursor);
    }
    statement = { kind: 'rollback', savepoint, ...span };
  } else if (cursor.acceptKeyword('SAVEPOINT')) {
    statement = { kind: 'savepoint', name: name(cursor), ...span };
  } else if (cursor.acceptKeyword('RELEASE')) {
    cursor.acceptKeyword('SAVEPOINT');
    statement = { kind: 'releaseSavepoint', name: name(cursor), ...span };
  } else throw unexpected(cursor.peek() ?? node);
  cursor.acceptKeyword(';');
  cursor.expectEnd();
  return statement;
}

function name(cursor: TokenCursor): Identifier {
  const node = cursor.next();
  if (node.type === 'identifier') return { text: node.text, quoted: false, ...spanOf(node) };
  if (node.type === 'quoted_identifier') return { text: node.text.slice(1, -1), quoted: true, ...spanOf(node) };
  throw unexpected(node);
}
