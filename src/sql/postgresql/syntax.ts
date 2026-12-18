import type { Expression, FunctionCall, Query, Span } from '../ast';
import type { SyntaxConverter, SyntaxNode } from '../convert/converter';
import { SqlSyntaxError } from '../convert/syntaxError';
import { flattenChildren, spanOf, TokenCursor, unexpected } from '../convert/tokens';
import type { SqlSyntax } from '../dialect';
import { createSequence, CURRENT_VALUE, NEXT_VALUE, sequenceArguments } from './sequences';
import { generateSeriesSource } from './series';

/** How PostgreSQL writes what the common converter reads otherwise, or not at all. */
export const postgresqlSyntax: Partial<SqlSyntax> = {
  statements: { create_sequence_statement: createSequence },
  expressions: {
    cast_expression: castOperator,
    binary_expression: binaryExpression,
    function_call: specialFunctionCall,
    typed_literal: typedLiteral,
  },
  tableSources: { function_call: generateSeriesSource },
  queryClauses: { limit_clause: limitClause },
};

/** `value::type`, PostgreSQL's spelling of `CAST(value AS type)`. */
function castOperator(node: SyntaxNode, c: SyntaxConverter): Expression | undefined {
  const cursor = TokenCursor.of(node);
  const first = cursor.next();
  if (!cursor.isKeyword('::')) return undefined;
  let expression = c.expression(first);
  while (cursor.acceptKeyword('::')) {
    const typeNode = cursor.expectType('type_name', 'data_type');
    expression = {
      kind: 'cast',
      operand: expression,
      type: c.typeName(typeNode),
      start: node.startIndex,
      end: typeNode.endIndex,
    };
  }
  cursor.expectEnd();
  return expression;
}

/**
 * The operators that PostgreSQL adds to the standard's: `ILIKE`, the regular expression matches `~`, `~*`, `!~` and
 * `!~*`, and `SIMILAR TO`. `LIKE` also takes a backslash as its escape character unless `ESCAPE` names another.
 */
// code-gauge-allow functionNcss -- One case per operator that PostgreSQL adds.
function binaryExpression(node: SyntaxNode, c: SyntaxConverter): Expression | undefined {
  const leftNode = node.childForFieldName('left');
  const rightNode = node.childForFieldName('right');
  if (!leftNode || !rightNode) return undefined;
  const words = node.children
    .filter((child) => child.id !== leftNode.id && child.id !== rightNode.id && child.type !== 'comment')
    .map((token) => token.text.toUpperCase());
  const span = spanOf(node);
  const not = words[0] === 'NOT';
  const operator = (not ? words.slice(1) : words).join(' ');
  switch (operator) {
    case 'LIKE':
    case 'ILIKE': {
      return likeExpression(
        c.expression(leftNode),
        c.expression(rightNode),
        undefined,
        not,
        operator === 'ILIKE',
        span
      );
    }
    case 'ESCAPE': {
      const like = escapedLike(leftNode, c);
      if (!like) return undefined;
      return { ...like, escape: c.expression(rightNode), ...span };
    }
    case 'SIMILAR TO': {
      const pattern = call('SIMILAR_TO_ESCAPE', [c.expression(rightNode)], spanOf(rightNode));
      return negated(not, regexMatch(c.expression(leftNode), pattern, false, span), span);
    }
    case '~':
    case '~*':
    case '!~':
    case '!~*': {
      if (not) return undefined;
      const match = regexMatch(c.expression(leftNode), c.expression(rightNode), operator.endsWith('*'), span);
      return negated(operator.startsWith('!'), match, span);
    }
    default: {
      return undefined;
    }
  }
}

const BACKSLASH: Expression = { kind: 'literal', value: '\\', start: 0, end: 0 };

function likeExpression(
  operand: Expression,
  pattern: Expression,
  escape: Expression | undefined,
  not: boolean,
  ignoreCase: boolean,
  span: Span
): Expression {
  // `ILIKE` compares as `LIKE` does after folding both sides to lower case, as PostgreSQL folds them.
  const fold = (expression: Expression): Expression =>
    ignoreCase ? call('LOWER', [expression], { start: expression.start, end: expression.end }) : expression;
  return { kind: 'like', operand: fold(operand), pattern: fold(pattern), escape: escape ?? BACKSLASH, not, ...span };
}

/** The `LIKE` or `ILIKE` that `ESCAPE` follows, which PostgreSQL's grammar reads as `(a LIKE b) ESCAPE c`. */
function escapedLike(node: SyntaxNode, c: SyntaxConverter): Extract<Expression, { kind: 'like' }> | undefined {
  if (node.type !== 'binary_expression') return undefined;
  const like = c.expression(node);
  return like.kind === 'like' && like.escape === BACKSLASH ? like : undefined;
}

function regexMatch(operand: Expression, pattern: Expression, ignoreCase: boolean, span: Span): FunctionCall {
  const flags: Expression[] = ignoreCase ? [{ kind: 'literal', value: 'i', ...span }] : [];
  // The operator, not a call written by name, so the result column is unnamed (`?column?`) as PostgreSQL names it.
  return { ...call('REGEXP_LIKE', [operand, pattern, ...flags], span), nameSpan: { start: span.end, end: span.end } };
}

function negated(not: boolean, expression: Expression, span: Span): Expression {
  return not ? { kind: 'unary', operator: 'not', operand: expression, ...span } : expression;
}

function call(name: string, args: Expression[], span: Span): FunctionCall {
  return {
    kind: 'function',
    name,
    nameSpan: span,
    arguments: args,
    star: false,
    distinct: false,
    filter: undefined,
    over: undefined,
    ...span,
  };
}

/**
 * The calls whose arguments the standard separates with keywords: `EXTRACT(field FROM source)`,
 * `SUBSTRING(text FROM start FOR count)`, `POSITION(part IN text)` and `TRIM([BOTH | LEADING | TRAILING] [chars] FROM
 * text)`. Each becomes the call of the function PostgreSQL defines it as.
 */
// code-gauge-allow functionCognitiveComplexity -- One case per call whose arguments keywords separate.
// code-gauge-allow functionNcss -- One case per call whose arguments keywords separate.
function specialFunctionCall(node: SyntaxNode, c: SyntaxConverter): Expression | undefined {
  const nameNode = node.childForFieldName('name') ?? node.childForFieldName('function');
  const name = nameNode?.text.toUpperCase();
  const argumentList = node.namedChildren.find((child) => child.type === 'argument_list');
  if (!nameNode || !argumentList || !name) return undefined;
  const items = flattenChildren(argumentList).slice(1, -1);
  const span = spanOf(node);
  const named = (callName: string, args: Expression[]): FunctionCall => ({
    ...call(callName, args, span),
    nameSpan: spanOf(nameNode),
  });
  if (name === NEXT_VALUE || name === CURRENT_VALUE) return named(name, sequenceArguments(argumentList, items, c));
  if (!items.some((item) => !item.isNamed && item.type !== ',') && name !== 'POSITION') {
    // PostgreSQL's grammar turns `TRIM(text[, chars])` into `btrim` too, which names the result column.
    return name === 'TRIM'
      ? named(
          'BTRIM',
          items.filter((item) => item.isNamed).map((item) => c.expression(item))
        )
      : undefined;
  }
  const cursor = new TokenCursor(argumentList, items);
  switch (name) {
    case 'EXTRACT': {
      const field = cursor.next();
      const name = field.type === 'string_literal' ? c.stringLiteral(field) : field.text;
      const fieldText: Expression = { kind: 'literal', value: name.toLowerCase(), ...spanOf(field) };
      cursor.expectKeyword('FROM');
      const source = c.expression(cursor.expectNamed());
      cursor.expectEnd();
      return named('EXTRACT', [fieldText, source]);
    }
    case 'SUBSTRING': {
      const text = c.expression(cursor.expectNamed());
      const start: Expression = cursor.acceptKeyword('FROM')
        ? c.expression(cursor.expectNamed())
        : { kind: 'literal', value: 1n, ...span };
      const count = cursor.acceptKeyword('FOR') ? [c.expression(cursor.expectNamed())] : [];
      cursor.expectEnd();
      // PostgreSQL reads a text `FROM` operand without `FOR` as a regular expression, even one that looks like a number.
      if (start.kind === 'literal' && typeof start.value === 'string' && count.length === 0) {
        throw new SqlSyntaxError('SUBSTRING の FROM に正規表現を書く形は、この採点環境では使えません。', start);
      }
      return named('SUBSTRING', [text, start, ...count]);
    }
    case 'POSITION': {
      const only = cursor.expectNamed();
      cursor.expectEnd();
      return positionCall(only, c, named);
    }
    case 'TRIM': {
      const side = cursor.acceptOneOf('BOTH', 'LEADING', 'TRAILING') ?? 'BOTH';
      const characters = cursor.isKeyword('FROM') ? [] : [c.expression(cursor.expectNamed())];
      cursor.expectKeyword('FROM');
      const text = c.expression(cursor.expectNamed());
      cursor.expectEnd();
      const trimName = side === 'BOTH' ? 'BTRIM' : side === 'LEADING' ? 'LTRIM' : 'RTRIM';
      return named(trimName, [text, ...characters]);
    }
    default: {
      return undefined;
    }
  }
}

/** `POSITION(part IN text)`, which PostgreSQL's grammar reads as the call of one `IN` expression. */
function positionCall(
  node: SyntaxNode,
  c: SyntaxConverter,
  named: (name: string, args: Expression[]) => FunctionCall
): Expression | undefined {
  if (node.type !== 'binary_expression') return undefined;
  const leftNode = node.childForFieldName('left');
  const rightNode = node.childForFieldName('right');
  const operators = node.children.filter((child) => child.id !== leftNode?.id && child.id !== rightNode?.id);
  if (!leftNode || !rightNode || operators.length !== 1 || operators[0].type.toUpperCase() !== 'IN') {
    return undefined;
  }
  return named('POSITION', [c.expression(rightNode), c.expression(leftNode)]);
}

const INTERVAL_UNITS: ReadonlySet<string> = new Set(['YEAR', 'MONTH', 'DAY', 'HOUR', 'MINUTE', 'SECOND']);

/**
 * `INTERVAL '1 day'` and `INTERVAL '1' DAY`, besides the `DATE` and `TIMESTAMP` literals of the standard. A unit after
 * the text applies to a whole number in it; other uses of a unit there are refused.
 */
function typedLiteral(node: SyntaxNode, c: SyntaxConverter): Expression | undefined {
  const value = node.namedChildren.find((child) => child.type === 'string_literal');
  if (!value) return undefined;
  const typeText = node.text
    .slice(0, value.startIndex - node.startIndex)
    .trim()
    .toUpperCase();
  if (typeText !== 'INTERVAL') return undefined;
  const span = spanOf(node);
  const text = c.stringLiteral(value);
  const fields = node.namedChildren.find((child) => child.type === 'interval_fields');
  const unit = fields?.text.trim().toUpperCase();
  if (fields && unit && (!INTERVAL_UNITS.has(unit) || !/^\s*[+-]?\d+\s*$/.test(text))) throw unexpected(fields);
  return {
    kind: 'literal',
    value: unit === undefined ? text : `${text.trim()} ${unit.toLowerCase()}`,
    type: { name: 'INTERVAL', arguments: [], ...span },
    ...span,
  };
}

/** `LIMIT count` and `LIMIT ALL`, which PostgreSQL writes besides the standard's `FETCH FIRST`. */
function limitClause(node: SyntaxNode, query: Query, c: SyntaxConverter): boolean {
  const cursor = TokenCursor.of(node);
  cursor.expectKeyword('LIMIT');
  if (query.limit) throw unexpected(node);
  if (!cursor.acceptKeyword('ALL')) query.limit = c.expression(cursor.expectNamed());
  cursor.expectEnd();
  return true;
}
