import type { Node } from '@willbooster/web-tree-sitter';

import type {
  Expression,
  Identifier,
  ObjectName,
  OrderingTerm,
  Query,
  Statement,
  TableSource,
  TypeName,
  WindowSpecification,
} from '../ast';
import type { SqlDialect } from '../dialect';
import {
  alterTableStatement,
  createIndexStatement,
  createTableStatement,
  createViewStatement,
  dropStatement,
} from './definitions';
import { convertExpression } from './expressions';
import { deleteStatement, insertStatement, updateStatement } from './modifications';
import { convertQuery, convertTableSource, orderBy, windowOver } from './queries';
import { SqlSyntaxError } from './syntaxError';
import { flattenChildren, namedChildren, spanOf, TokenCursor, typeArgument, unexpected } from './tokens';
import { transactionStatement } from './transactions';

export type SyntaxNode = Node;

/**
 * Converts a grammar's tree into `ast.ts`. Each method first asks the dialect's {@link SqlDialect.syntax} for a converter
 * of the node's type and falls back to the common one, which reads the node shapes of all four grammars.
 */
export class SyntaxConverter {
  constructor(readonly dialect: SqlDialect) {}

  statements(root: Node): Statement[] {
    return namedChildren(root).map((node) => this.statement(node));
  }

  // code-gauge-allow functionNcss -- The dispatch, one case per statement node type across the grammars.
  statement(node: Node): Statement {
    const custom = this.dialect.syntax.statements[node.type]?.(node, this);
    if (custom) return custom;
    const span = spanOf(node);
    switch (node.type) {
      case 'select_statement': {
        return { kind: 'query', query: this.query(node), ...span };
      }
      case 'insert_statement': {
        return insertStatement(node, this);
      }
      case 'update_statement': {
        return updateStatement(node, this);
      }
      case 'delete_statement': {
        return deleteStatement(node, this);
      }
      case 'create_table_statement': {
        return createTableStatement(node, this);
      }
      case 'create_view_statement': {
        return createViewStatement(node, this);
      }
      case 'create_index_statement': {
        return createIndexStatement(node, this);
      }
      case 'drop_statement': {
        return dropStatement(node, this);
      }
      case 'alter_table_statement': {
        return alterTableStatement(node, this);
      }
      case 'begin_statement':
      case 'commit_statement':
      case 'rollback_statement':
      case 'savepoint_statement':
      case 'release_statement':
      case 'generic_statement': {
        return transactionStatement(node);
      }
      default: {
        throw unexpected(node);
      }
    }
  }

  query(node: Node): Query {
    return convertQuery(node, this);
  }

  expression(node: Node): Expression {
    return this.dialect.syntax.expressions[node.type]?.(node, this) ?? convertExpression(node, this);
  }

  tableSource(node: Node): TableSource {
    return this.dialect.syntax.tableSources[node.type]?.(node, this) ?? convertTableSource(node, this);
  }

  windowOver(cursor: TokenCursor): WindowSpecification {
    return windowOver(cursor, this);
  }

  orderBy(node: Node): OrderingTerm[] {
    return orderBy(node, this);
  }

  identifier(node: Node): Identifier {
    const span = spanOf(node);
    switch (node.type) {
      case 'identifier':
      case 'keyword': {
        return { text: node.text, quoted: false, ...span };
      }
      case 'quoted_identifier': {
        return { text: unquote(node.text), quoted: true, ...span };
      }
      case 'string_literal': {
        // SQLite and MySQL accept a string as an alias.
        return { text: this.stringLiteral(node), quoted: true, ...span };
      }
      default: {
        if (!node.isNamed && /^\w+$/.test(node.text)) return { text: node.text, quoted: false, ...span };
        throw unexpected(node);
      }
    }
  }

  objectName(node: Node): ObjectName {
    const parts = (node.type === 'qualified_name' || node.type === 'object_name' ? flattenChildren(node) : [node])
      .filter((child) => child.type !== '.')
      .map((child) => this.identifier(child));
    if (parts.length === 0) throw unexpected(node);
    return { parts, ...spanOf(node) };
  }

  /** The names in a parenthesized list of columns, which some grammars write as key parts or indexed columns. */
  columnNames(node: Node): Identifier[] {
    const cursor = TokenCursor.of(node, new Set(['key_part_list']));
    const names: Identifier[] = [];
    cursor.expectKeyword('(');
    do names.push(this.columnName(cursor.next()));
    while (cursor.acceptKeyword(','));
    cursor.expectKeyword(')');
    cursor.expectEnd();
    return names;
  }

  /** A column's name in a list of columns, unwrapping the nodes that index definitions use. */
  columnName(node: Node): Identifier {
    if (['key_part', 'indexed_column', 'index_element', 'ordering_term', 'column_reference'].includes(node.type)) {
      const parts = flattenChildren(node, new Set(['column_reference']));
      if (parts.length !== 1) throw unexpected(node);
      return this.columnName(parts[0]);
    }
    return this.identifier(node);
  }

  typeName(node: Node): TypeName {
    const cursor = TokenCursor.of(node, new Set(['type_arguments']));
    const words: string[] = [];
    while (cursor.peek() && !cursor.isKeyword('(')) {
      const word = cursor.next();
      if (word.type !== 'identifier' && !/^\w+$/.test(word.type)) throw unexpected(word);
      words.push(word.text.toUpperCase());
    }
    const args = cursor.acceptKeyword('(') ? typeArguments(cursor, words) : [];
    // MySQL writes attributes after the arguments, as in `INT(11) UNSIGNED`.
    while (cursor.peek()?.type === 'identifier') words.push(cursor.next().text.toUpperCase());
    cursor.expectEnd();
    if (words.length === 0) throw unexpected(node);
    return { name: words.join(' '), arguments: args, ...spanOf(node) };
  }

  /** The text of a string literal. The standard doubles a quote to write one; dialects with escapes convert their own. */
  stringLiteral(node: Node): string {
    const { text } = node;
    const quote = text[0];
    if ((quote !== "'" && quote !== '"') || text.at(-1) !== quote || text.length < 2) {
      throw new SqlSyntaxError(`「${text}」は、この採点環境では使えません。`, spanOf(node));
    }
    return text.slice(1, -1).replaceAll(quote + quote, quote);
  }
}

/** The numbers of a type's arguments up to `)`, adding the unit after a length to `words`. */
function typeArguments(cursor: TokenCursor, words: string[]): number[] {
  const args: number[] = [];
  do {
    // A scale may be negative, as in Oracle's `NUMBER(5, -2)`, which rounds to hundreds.
    const negative = cursor.acceptKeyword('-');
    const argument = cursor.expectType('numeric_literal');
    args.push(negative ? -typeArgument(argument) : typeArgument(argument));
    // A unit may follow a length, as in Oracle's `VARCHAR2(10 CHAR)`.
    if (cursor.peek()?.type === 'identifier') words.push(cursor.next().text.toUpperCase());
  } while (cursor.acceptKeyword(','));
  cursor.expectKeyword(')');
  return args;
}

function unquote(text: string): string {
  const open = text[0];
  const close = open === '[' ? ']' : open;
  return text.slice(1, -1).replaceAll(close + close, close);
}
