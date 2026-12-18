import type { Expression, Identifier, Query, QueryBody, Span, TableSource } from '../ast';
import type { SyntaxConverter, SyntaxNode } from '../convert/converter';
import { SqlSyntaxError } from '../convert/syntaxError';
import { spanOf, unexpected } from '../convert/tokens';
import { SqlDecimal, type SqlValue } from '../values';

const SERIES_NAME = 'generate_series';
/** The internal function that passes an argument of the series on only when it is an exact number or NULL. */
export const SERIES_BOUND = 'GENERATE_SERIES_BOUND';

/**
 * `generate_series(start, stop[, step])` in `FROM`, as the recursive query that counts from `start` toward `stop`.
 * Arguments other than exact numbers are refused when they are read: PostgreSQL has no series of dates without an
 * interval step, nor of text or floating-point numbers, and a series of timestamps would need timestamp arithmetic.
 */
export function generateSeriesSource(node: SyntaxNode, c: SyntaxConverter): TableSource | undefined {
  const nameNode = node.childForFieldName('name');
  if (nameNode?.text.toLowerCase() !== SERIES_NAME) return undefined;
  const argumentNodes = node.childForFieldName('arguments')?.namedChildren ?? [];
  if (argumentNodes.length < 2 || argumentNodes.length > 3) throw unexpected(node);
  const span = spanOf(node);
  const build = new SeriesBuilder(span);
  const [startArgument, stopArgument, stepArgument = build.literal(1n)] = argumentNodes.map((argument) =>
    c.expression(argument)
  ) as [Expression, Expression, Expression | undefined];
  if (stepArgument.kind === 'literal' && isZero(stepArgument.value)) {
    throw new SqlSyntaxError('generate_series の刻みに 0 は使えません。', span);
  }
  const [start, stop, step] = [startArgument, stopArgument, stepArgument].map((argument) => build.bound(argument)) as [
    Expression,
    Expression,
    Expression,
  ];
  const value = build.column();
  const next = build.binary('+', value, step);
  // The sign of the step, which decides the direction, is read as whether one step moves `start` up or down.
  const ascending = build.binary('<', start, build.binary('+', start, step));
  const descending = build.binary('>', start, build.binary('+', start, step));
  const within = (current: Expression): Expression =>
    build.binary(
      'or',
      build.binary('and', ascending, build.binary('<=', current, stop)),
      build.binary('and', descending, build.binary('>=', current, stop))
    );
  const counting = build.query({
    kind: 'setOperation',
    operator: 'union',
    all: true,
    left: build.select(start, false, undefined),
    right: build.select(next, true, within(next)),
    ...span,
  });
  const series = { name: build.identifier(SERIES_NAME), columns: [build.identifier(SERIES_NAME)], query: counting };
  const outer = build.query(build.select(value, true, within(value)), [{ ...series, recursive: true, ...span }]);
  return {
    kind: 'derived',
    query: outer,
    alias: undefined,
    columns: [columnName(node, c) ?? build.identifier(SERIES_NAME)],
    ...span,
  };
}

function isZero(value: SqlValue): boolean {
  return value === 0n || (value instanceof SqlDecimal && value.isZero());
}

/**
 * The name of the series' column when an alias without a column list follows the call: PostgreSQL names the only
 * column of a function returning single values after the alias, which the common converter reads after this hook.
 */
function columnName(node: SyntaxNode, c: SyntaxConverter): Identifier | undefined {
  let next = node.nextSibling;
  if (next?.type.toUpperCase() === 'AS') next = next.nextSibling;
  if (next?.type !== 'identifier' && next?.type !== 'quoted_identifier') return undefined;
  return next.nextSibling?.type === 'column_list' ? undefined : c.identifier(next);
}

/** Builds the parts of the series' query, all located at the call. */
class SeriesBuilder {
  constructor(private readonly span: Span) {}

  identifier(text: string): Identifier {
    return { text, quoted: true, ...this.span };
  }

  column(): Expression {
    return { kind: 'column', table: undefined, name: this.identifier(SERIES_NAME), ...this.span };
  }

  literal(value: bigint): Expression {
    return { kind: 'literal', value, ...this.span };
  }

  bound(argument: Expression): Expression {
    return {
      kind: 'function',
      name: SERIES_BOUND,
      nameSpan: this.span,
      arguments: [argument],
      star: false,
      distinct: false,
      filter: undefined,
      over: undefined,
      ...this.span,
    };
  }

  binary(
    operator: Extract<Expression, { kind: 'binary' }>['operator'],
    left: Expression,
    right: Expression
  ): Expression {
    return { kind: 'binary', operator, left, right, ...this.span };
  }

  select(item: Expression, fromSeries: boolean, where: Expression | undefined): QueryBody {
    return {
      kind: 'select',
      distinct: false,
      items: [{ kind: 'expression', expression: item, alias: undefined, ...this.span }],
      from: fromSeries
        ? [
            {
              kind: 'table',
              name: { parts: [this.identifier(SERIES_NAME)], ...this.span },
              alias: undefined,
              ...this.span,
            },
          ]
        : [],
      where,
      groupBy: [],
      having: undefined,
      windows: [],
      ...this.span,
    };
  }

  query(body: QueryBody, withQueries: Query['with'] = []): Query {
    return { with: withQueries, body, orderBy: [], offset: undefined, limit: undefined, ...this.span };
  }
}
