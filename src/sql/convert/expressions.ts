// oxlint-disable unicorn/no-null -- SQL NULL is represented as null, apart from undefined for an absent value.
import type { Node } from '@willbooster/web-tree-sitter';

import type {
  BinaryOperator,
  CaseExpression,
  Expression,
  FunctionCall,
  Identifier,
  IsExpression,
  OrderingTerm,
  QuantifiedExpression,
  Query,
  Span,
  TypeName,
} from '../ast';
import { parseNumericLiteral, type SqlNumber } from '../values';
import type { SyntaxConverter } from './converter';
import { SqlSyntaxError } from './syntaxError';
import { flattenChildren, isWord, namedChildren, spanOf, TokenCursor, typeArgument, unexpected } from './tokens';

/** Keywords that read as column names in some grammars but call a function without parentheses. */
const NILADIC_FUNCTIONS = new Set(['CURRENT_DATE', 'CURRENT_TIME', 'CURRENT_TIMESTAMP', 'LOCALTIMESTAMP']);

const BINARY_OPERATORS: Readonly<Record<string, BinaryOperator>> = {
  '+': '+',
  '-': '-',
  '*': '*',
  '/': '/',
  '%': '%',
  '||': '||',
  '=': '=',
  '<>': '<>',
  '!=': '<>',
  '^=': '<>',
  '<': '<',
  '<=': '<=',
  '>': '>',
  '>=': '>=',
  AND: 'and',
  OR: 'or',
};

const COMPARISONS = new Set<string>(['=', '<>', '<', '<=', '>', '>=']);

// code-gauge-allow functionNcss -- The dispatch, one case per expression node type across the grammars.
export function convertExpression(node: Node, c: SyntaxConverter): Expression {
  const span = spanOf(node);
  switch (node.type) {
    case 'numeric_literal': {
      return { kind: 'literal', value: numericLiteral(node), ...span };
    }
    case 'string_literal': {
      return { kind: 'literal', value: c.stringLiteral(node), ...span };
    }
    case 'null': {
      return { kind: 'literal', value: null, ...span };
    }
    case 'boolean_literal': {
      return { kind: 'literal', value: node.text.toUpperCase() === 'TRUE', ...span };
    }
    case 'typed_literal': {
      return typedLiteral(node, c);
    }
    case 'current_time':
    case 'current_value': {
      return niladicCall(node.text.toUpperCase(), span);
    }
    case 'column_reference': {
      return columnReference(node, c);
    }
    case 'parenthesized_expression': {
      const items = namedChildren(node);
      if (items.length === 1) return { ...c.expression(items[0]), start: span.start, end: span.end };
      return { kind: 'row', items: items.map((item) => c.expression(item)), ...span };
    }
    case 'row_expression':
    case 'row_value':
    case 'expression_list': {
      return { kind: 'row', items: namedChildren(node).map((item) => c.expression(item)), ...span };
    }
    case 'unary_expression': {
      return unaryExpression(node, c);
    }
    case 'binary_expression': {
      return binaryExpression(node, c);
    }
    case 'is_expression': {
      return isExpression(node, c);
    }
    case 'between_expression': {
      return betweenExpression(node, c);
    }
    case 'in_expression': {
      return inExpression(node, c);
    }
    case 'like_expression': {
      return likeExpression(node, c);
    }
    case 'exists_expression': {
      return { kind: 'exists', query: subqueryOf(node, c), ...span };
    }
    case 'subquery': {
      return { kind: 'subquery', query: subqueryOf(node, c), ...span };
    }
    case 'case_expression': {
      return caseExpression(node, c);
    }
    case 'cast_expression': {
      const cursor = TokenCursor.of(node);
      cursor.expectKeyword('CAST');
      cursor.expectKeyword('(');
      const operand = c.expression(cursor.expectNamed());
      cursor.expectKeyword('AS');
      const type = c.typeName(cursor.expectType('type_name', 'data_type'));
      cursor.expectKeyword(')');
      cursor.expectEnd();
      return { kind: 'cast', operand, type, ...span };
    }
    case 'function_call': {
      return functionCall(node, c);
    }
    default: {
      throw unexpected(node);
    }
  }
}

function numericLiteral(node: Node): SqlNumber {
  const value = parseNumericLiteral(node.text);
  if (value === undefined) throw unexpected(node);
  return value;
}

function typedLiteral(node: Node, c: SyntaxConverter): Expression {
  const span = spanOf(node);
  let typeText: string;
  let valueText: string;
  const value = namedChildren(node).find((child) => child.type === 'string_literal');
  if (value) {
    typeText = node.text.slice(0, value.startIndex - node.startIndex).trim();
    valueText = c.stringLiteral(value);
  } else {
    // MySQL's grammar reads the whole literal as one token.
    const match = /^(\w+)\s*'((?:[^']|'')*)'$/s.exec(node.text);
    if (!match) throw unexpected(node);
    typeText = match[1];
    valueText = match[2].replaceAll("''", "'");
  }
  const typeName = typeText.toUpperCase().replaceAll(/\s+/g, ' ');
  if (!['DATE', 'TIMESTAMP'].includes(typeName)) throw unexpected(node);
  return { kind: 'literal', value: valueText, type: { name: typeName, arguments: [], ...span }, ...span };
}

function niladicCall(name: string, span: Span): FunctionCall {
  return {
    kind: 'function',
    name,
    nameSpan: span,
    arguments: [],
    star: false,
    distinct: false,
    filter: undefined,
    over: undefined,
    ...span,
  };
}

function columnReference(node: Node, c: SyntaxConverter): Expression {
  const span = spanOf(node);
  const parts: Identifier[] = [];
  for (const child of flattenChildren(node)) {
    if (child.type === '.') continue;
    if (child.type === 'all_columns' || child.type === '*') throw unexpected(child);
    parts.push(c.identifier(child));
  }
  const name = parts.pop();
  if (!name) throw unexpected(node);
  if (parts.length === 0 && !name.quoted) {
    const upper = name.text.toUpperCase();
    if (NILADIC_FUNCTIONS.has(upper)) return niladicCall(upper, span);
    // SQLite's grammar reads TRUE and FALSE as names, which always mean the boolean values here: a column so named must be
    // quoted.
    if (upper === 'TRUE' || upper === 'FALSE') return { kind: 'literal', value: upper === 'TRUE', ...span };
  }
  const table =
    parts.length === 0 ? undefined : { parts, start: parts[0].start, end: parts.at(-1)?.end ?? parts[0].end };
  return { kind: 'column', table, name, ...span };
}

function unaryExpression(node: Node, c: SyntaxConverter): Expression {
  const cursor = TokenCursor.of(node);
  const operator = cursor.next();
  const operand = c.expression(cursor.expectNamed());
  cursor.expectEnd();
  const span = spanOf(node);
  if (operator.type === '-' || operator.type === '+')
    return { kind: 'unary', operator: operator.type, operand, ...span };
  if (isWord(operator, 'NOT')) return { kind: 'unary', operator: 'not', operand, ...span };
  throw unexpected(operator);
}

// code-gauge-allow functionCognitiveComplexity -- The grammars spell IS, IN, LIKE and quantified comparisons as binary expressions in different ways.
// code-gauge-allow functionNcss -- The grammars spell IS, IN, LIKE and quantified comparisons as binary expressions in different ways.
function binaryExpression(node: Node, c: SyntaxConverter): Expression {
  const span = spanOf(node);
  const leftNode = node.childForFieldName('left');
  const rightNode = node.childForFieldName('right');
  if (!leftNode || !rightNode) throw unexpected(node);
  const operatorTokens = node.children.filter(
    (child) => child.id !== leftNode.id && child.id !== rightNode.id && child.type !== 'comment'
  );
  const words = operatorTokens.map((token) => token.text.toUpperCase());
  const operatorText = words.join(' ');
  const mapped = BINARY_OPERATORS[operatorText];
  if (rightNode.type === 'quantified_expression') {
    if (!mapped || !COMPARISONS.has(mapped)) throw unexpected(operatorTokens[0] ?? node);
    const quantifier = flattenChildren(rightNode)[0].text.toUpperCase();
    return quantified(c.expression(leftNode), mapped, quantifier, subqueryOf(rightNode, c), span);
  }
  if (mapped)
    return { kind: 'binary', operator: mapped, left: c.expression(leftNode), right: c.expression(rightNode), ...span };
  const not = words[0] === 'NOT' || (words[0] === 'IS' && words[1] === 'NOT');
  const core = words.filter((word, index) => !(word === 'NOT' && (index === 0 || words[0] === 'IS')));
  switch (core.join(' ')) {
    case 'IS':
    case 'IS DISTINCT FROM': {
      return isTest(c.expression(leftNode), rightNode, core.length > 1, not, span, c);
    }
    case 'IN': {
      return inOperand(c.expression(leftNode), rightNode, not, span, c);
    }
    case 'LIKE': {
      return {
        kind: 'like',
        operand: c.expression(leftNode),
        pattern: c.expression(rightNode),
        escape: undefined,
        not,
        ...span,
      };
    }
    case 'ESCAPE': {
      // PostgreSQL's grammar reads `a LIKE b ESCAPE c` as `(a LIKE b) ESCAPE c`.
      const like = c.expression(leftNode);
      if (like.kind !== 'like' || like.escape || leftNode.type !== 'binary_expression')
        throw unexpected(operatorTokens[0]);
      return { ...like, escape: c.expression(rightNode), ...span };
    }
    default: {
      // MySQL's grammar puts the quantifier of `a = ANY (subquery)` among the operator's tokens.
      const quantifier = core.at(-1);
      const comparison = BINARY_OPERATORS[core.slice(0, -1).join(' ')];
      if (
        !not &&
        (quantifier === 'ANY' || quantifier === 'SOME' || quantifier === 'ALL') &&
        comparison &&
        COMPARISONS.has(comparison)
      ) {
        return quantified(c.expression(leftNode), comparison, quantifier, subqueryOf(rightNode, c), span);
      }
      throw unexpected(operatorTokens[0] ?? node);
    }
  }
}

function quantified(
  operand: Expression,
  operator: BinaryOperator,
  quantifier: string,
  query: Query,
  span: Span
): QuantifiedExpression {
  return {
    kind: 'quantified',
    operator: operator as QuantifiedExpression['operator'],
    quantifier: quantifier === 'ALL' ? 'all' : 'any',
    operand,
    query,
    ...span,
  };
}

/** Converts what follows `IS` or `IS NOT`: `NULL`, a truth value, or (with `distinct`) the other side of `DISTINCT FROM`. */
function isTest(
  operand: Expression,
  rightNode: Node,
  distinct: boolean,
  not: boolean,
  span: Span,
  c: SyntaxConverter
): IsExpression {
  if (distinct)
    return { kind: 'is', operand, not, test: { kind: 'distinctFrom', other: c.expression(rightNode) }, ...span };
  const word = rightNode.text.toUpperCase();
  if (rightNode.type === 'null' || word === 'NULL')
    return { kind: 'is', operand, not, test: { kind: 'null' }, ...span };
  if (word === 'TRUE' || word === 'FALSE' || word === 'UNKNOWN') {
    return {
      kind: 'is',
      operand,
      not,
      test: { kind: 'boolean', value: word === 'UNKNOWN' ? null : word === 'TRUE' },
      ...span,
    };
  }
  throw unexpected(rightNode);
}

function isExpression(node: Node, c: SyntaxConverter): Expression {
  const cursor = TokenCursor.of(node);
  const operand = c.expression(cursor.expectNamed());
  cursor.expectKeyword('IS');
  const not = cursor.acceptKeyword('NOT');
  const next = cursor.next();
  cursor.expectEnd();
  return isTest(operand, next, false, not, spanOf(node), c);
}

function betweenExpression(node: Node, c: SyntaxConverter): Expression {
  const cursor = TokenCursor.of(node);
  const operand = c.expression(cursor.expectNamed());
  const not = cursor.acceptKeyword('NOT');
  cursor.expectKeyword('BETWEEN');
  const low = c.expression(cursor.expectNamed());
  cursor.expectKeyword('AND');
  const high = c.expression(cursor.expectNamed());
  cursor.expectEnd();
  return { kind: 'between', operand, low, high, not, ...spanOf(node) };
}

function inExpression(node: Node, c: SyntaxConverter): Expression {
  const cursor = TokenCursor.of(node);
  const operand = c.expression(cursor.expectNamed());
  const not = cursor.acceptKeyword('NOT');
  cursor.expectKeyword('IN');
  const span = spanOf(node);
  if (cursor.acceptKeyword('(')) {
    // SQLite's grammar spells out the parentheses of the list.
    const first = cursor.peek();
    if (first?.type === 'select_statement') {
      const query = c.query(cursor.next());
      cursor.expectKeyword(')');
      cursor.expectEnd();
      return { kind: 'inQuery', operand, query, not, ...span };
    }
    const list: Expression[] = [];
    while (!cursor.acceptKeyword(')')) {
      list.push(c.expression(cursor.expectNamed()));
      if (!cursor.isKeyword(')')) cursor.expectKeyword(',');
    }
    cursor.expectEnd();
    return { kind: 'inList', operand, list, not, ...span };
  }
  const right = cursor.expectNamed();
  cursor.expectEnd();
  return inOperand(operand, right, not, span, c);
}

/** Converts the right side of `IN`: a subquery or a parenthesized list. */
function inOperand(operand: Expression, right: Node, not: boolean, span: Span, c: SyntaxConverter): Expression {
  if (right.type === 'subquery') return { kind: 'inQuery', operand, query: subqueryOf(right, c), not, ...span };
  const list = c.expression(right);
  if (list.kind === 'row') return { kind: 'inList', operand, list: list.items, not, ...span };
  if (list.kind === 'subquery') return { kind: 'inQuery', operand, query: list.query, not, ...span };
  if (right.type === 'parenthesized_expression') return { kind: 'inList', operand, list: [list], not, ...span };
  throw unexpected(right);
}

function likeExpression(node: Node, c: SyntaxConverter): Expression {
  const cursor = TokenCursor.of(node);
  const operand = c.expression(cursor.expectNamed());
  const not = cursor.acceptKeyword('NOT');
  cursor.expectKeyword('LIKE');
  const pattern = c.expression(cursor.expectNamed());
  const escape = cursor.acceptKeyword('ESCAPE') ? c.expression(cursor.expectNamed()) : undefined;
  cursor.expectEnd();
  return { kind: 'like', operand, pattern, escape, not, ...spanOf(node) };
}

/** The query of a `subquery`, `EXISTS`, or quantified node, which some grammars wrap in a `subquery` node. */
function subqueryOf(node: Node, c: SyntaxConverter): Query {
  const cursor = TokenCursor.of(node);
  cursor.acceptOneOf('EXISTS', 'ANY', 'SOME', 'ALL');
  if (cursor.peek()?.type === 'subquery') {
    const inner = cursor.next();
    cursor.expectEnd();
    return subqueryOf(inner, c);
  }
  cursor.expectKeyword('(');
  const query = c.query(cursor.expectType('select_statement'));
  cursor.expectKeyword(')');
  cursor.expectEnd();
  return query;
}

function caseExpression(node: Node, c: SyntaxConverter): CaseExpression {
  const cursor = TokenCursor.of(node);
  cursor.expectKeyword('CASE');
  const operand = cursor.peek()?.type === 'when_clause' ? undefined : c.expression(cursor.expectNamed());
  const branches: CaseExpression['branches'] = [];
  while (cursor.peek()?.type === 'when_clause') {
    const when = TokenCursor.of(cursor.next());
    when.expectKeyword('WHEN');
    const condition = c.expression(when.expectNamed());
    when.expectKeyword('THEN');
    const result = c.expression(when.expectNamed());
    when.expectEnd();
    branches.push({ when: condition, result });
  }
  const elseExpression = cursor.acceptKeyword('ELSE') ? c.expression(cursor.expectNamed()) : undefined;
  cursor.expectKeyword('END');
  cursor.expectEnd();
  return { kind: 'case', operand, branches, else: elseExpression, ...spanOf(node) };
}

// code-gauge-allow functionCognitiveComplexity -- DISTINCT, *, FILTER and OVER appear in different nodes across the grammars.
// code-gauge-allow functionNcss -- DISTINCT, *, FILTER and OVER appear in different nodes across the grammars.
function functionCall(node: Node, c: SyntaxConverter): Expression {
  const span = spanOf(node);
  const nameNode = node.childForFieldName('name') ?? node.childForFieldName('function');
  if (!nameNode) throw unexpected(node);
  const nameParts = flattenChildren(nameNode).filter((child) => child.type !== '.');
  const qualified = nameNode.type === 'identifier' ? [nameNode] : nameParts;
  if (qualified.length !== 1 || qualified[0].type !== 'identifier') throw unexpected(nameNode);
  const name = qualified[0].text.toUpperCase();
  const cursor = TokenCursor.of(node, ARGUMENT_WRAPPERS);
  while (cursor.peek() && cursor.peek()?.id !== nameNode.id) cursor.next();
  cursor.expectType(nameNode.type);
  cursor.expectKeyword('(');
  if (name === 'CAST') return castCall(cursor, c, span);
  const distinct = cursor.acceptKeyword('DISTINCT');
  if (!distinct) cursor.acceptKeyword('ALL');
  const args: Expression[] = [];
  let star = false;
  let ordering: OrderingTerm[] = [];
  if (cursor.acceptType('all_columns') ?? cursor.acceptKeyword('*')) star = true;
  else {
    while (!cursor.isKeyword(')')) {
      const orderNode = cursor.acceptType('order_by_clause');
      if (orderNode) {
        ordering = c.orderBy(orderNode);
        break;
      }
      const argument = cursor.expectNamed();
      args.push(argumentExpression(argument, name, c));
      if (!cursor.isKeyword(')') && cursor.peek()?.type !== 'order_by_clause') cursor.expectKeyword(',');
    }
  }
  cursor.expectKeyword(')');
  // Oracle's LISTAGG orders its rows in a WITHIN GROUP clause after the call.
  if (ordering.length === 0 && cursor.acceptKeyword('WITHIN')) {
    cursor.expectKeyword('GROUP');
    cursor.expectKeyword('(');
    ordering = c.orderBy(cursor.expectType('order_by_clause'));
    cursor.expectKeyword(')');
  }
  const filterNode = cursor.acceptType('filter_clause');
  const filterCursor = filterNode ? TokenCursor.of(filterNode) : cursor;
  const filter = filterCursor.isKeyword('FILTER') ? filterCondition(filterCursor, c) : undefined;
  if (filterNode) filterCursor.expectEnd();
  const over = cursor.done ? undefined : c.windowOver(cursor);
  cursor.expectEnd();
  return {
    kind: 'function',
    name,
    nameSpan: spanOf(nameNode),
    arguments: args,
    star,
    distinct,
    orderBy: ordering.length > 0 ? ordering : undefined,
    filter,
    over,
    ...span,
  };
}

/** The condition of `FILTER (WHERE ...)`, which the SQLite and PostgreSQL grammars wrap in a `where_clause` node. */
function filterCondition(cursor: TokenCursor, c: SyntaxConverter): Expression {
  cursor.expectKeyword('FILTER');
  cursor.expectKeyword('(');
  const whereNode = cursor.acceptType('where_clause');
  const where = whereNode ? TokenCursor.of(whereNode) : cursor;
  where.expectKeyword('WHERE');
  const condition = c.expression(where.expectNamed());
  if (whereNode) where.expectEnd();
  cursor.expectKeyword(')');
  return condition;
}

/** Wrappers that only group a call's arguments. */
const ARGUMENT_WRAPPERS: ReadonlySet<string> = new Set(['argument_list', 'over_clause']);

/** Converts an argument, which Oracle's grammar wraps in an `argument` node that also holds keywords it does not know. */
function argumentExpression(node: Node, functionName: string, c: SyntaxConverter): Expression {
  if (node.type !== 'argument') return c.expression(node);
  const parts = namedChildren(node);
  if (parts.length !== 1 || node.children.length !== 1) {
    throw new SqlSyntaxError(`${functionName} のこの書き方は、この採点環境では使えません。`, spanOf(node));
  }
  return c.expression(parts[0]);
}

/** `CAST(x AS type)`, which MySQL's and Oracle's grammars read as a call. */
function castCall(cursor: TokenCursor, c: SyntaxConverter, span: Span): Expression {
  const first = cursor.expectNamed();
  if (first.type !== 'argument') {
    const operand = c.expression(first);
    cursor.expectKeyword('AS');
    const type = c.typeName(cursor.expectType('data_type', 'type_name'));
    cursor.expectKeyword(')');
    cursor.expectEnd();
    return { kind: 'cast', operand, type, ...span };
  }
  cursor.expectKeyword(')');
  cursor.expectEnd();
  return { kind: 'cast', ...oracleCast(first, c), ...span };
}

/** The operand and type of a CAST, which Oracle's grammar reads as an expression, loose words and a parenthesized group. */
function oracleCast(argument: Node, c: SyntaxConverter): { operand: Expression; type: TypeName } {
  const inner = TokenCursor.of(argument);
  const operand = c.expression(inner.expectNamed());
  inner.expectKeyword('AS');
  const words: string[] = [];
  const typeStart = inner.peek()?.startIndex ?? argument.endIndex;
  while (inner.peek()?.type === 'identifier') words.push(inner.next().text.toUpperCase());
  const group = inner.acceptType('token_group');
  const typeArguments = group ? castTypeArguments(group, words) : [];
  inner.expectEnd();
  if (words.length === 0) throw unexpected(argument);
  return {
    operand,
    type: { name: words.join(' '), arguments: typeArguments, start: typeStart, end: argument.endIndex },
  };
}

/** The numbers in the parentheses of Oracle's CAST type, adding the unit after a length to `words`. */
function castTypeArguments(group: Node, words: string[]): number[] {
  const typeArguments: number[] = [];
  let negative = false;
  for (const child of group.children) {
    if (child.type === '(' || child.type === ')' || child.type === ',') continue;
    // A scale may be negative, as in `NUMBER(5, -2)`, which rounds to hundreds.
    if (child.type === '-' && !negative) negative = true;
    // A unit may follow a length, as in `VARCHAR2(10 CHAR)`, which joins the name's words as `typeName` reads it.
    else if (child.type === 'identifier' && typeArguments.length > 0 && !negative) words.push(child.text.toUpperCase());
    else if (child.type === 'numeric_literal') {
      typeArguments.push(negative ? -typeArgument(child) : typeArgument(child));
      negative = false;
    } else throw unexpected(child);
  }
  return typeArguments;
}
