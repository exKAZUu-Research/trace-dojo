// oxlint-disable unicorn/no-null -- SQL NULL is represented as null, apart from undefined for an absent value.
import { holdsForOrder } from '../../interpreter/comparison';
// code-gauge-allow-file fileNcss -- Expressions, aggregates and windows share the compile context.
import type {
  BinaryExpression,
  Expression,
  FunctionCall,
  Identifier,
  LikeExpression,
  OrderingTerm,
  QuantifiedExpression,
  Query,
  Span,
  WindowSpecification,
} from '../ast';
import { isDateKind } from '../dates';
import type { SqlSemantics } from '../dialect';
import { SqlRuntimeError, unsupported } from '../errors';
import type { AggregateFunction, ScalarFunction, WindowFunction } from '../functions';
import type { SqlType } from '../types';
import {
  arithmetic,
  type ArithmeticOperator,
  boundedText,
  compareNonNull,
  negate,
  sameValue,
  type SqlValue,
  textOf,
  toDecimal,
  valueKey,
} from '../values';
import { and, numberOperand, or, truthOf } from './conditions';
import { compileQuery } from './queries';
import {
  columnReader,
  type Evaluate,
  type Frame,
  keyOf,
  type Relation,
  type ResolvedColumn,
  resolvedColumn,
  type RunContext,
  type Scope,
} from './scope';

/** Where an expression stands, which decides what it may refer to. */
export interface ExpressionContext {
  readonly run: RunContext;
  readonly scope: Scope;
  /** Set in a grouped query: then a column must be grouped or lie inside an aggregate. */
  readonly grouping: Grouping | undefined;
  /** Why aggregates are not allowed here, or `undefined` where they are. */
  readonly aggregatesForbidden: string | undefined;
  /** Collects window function calls where they are allowed. */
  readonly windows: WindowCollector | undefined;
  /** The select list's expressions by the keys of their aliases, where the dialect lets a clause name them. */
  readonly aliases?: ReadonlyMap<string, Expression>;
}

export interface Grouping {
  /** The {@link expressionKey}s of the `GROUP BY` expressions. */
  readonly expressionKeys: ReadonlySet<string>;
  /** The columns of the query's own scope that `GROUP BY` names. */
  readonly columns: ReadonlySet<number>;
}

/** A window function call of a query, which the query computes for every row before its `SELECT` list. */
export interface WindowCall {
  readonly evaluate: (
    rows: readonly Frame[],
    index: number,
    frameStart: number,
    frameEnd: number,
    peers: PeerInfo
  ) => SqlValue;
  readonly specification: WindowSpecification;
  readonly partitionBy: readonly Evaluate[];
  readonly orderBy: readonly CompiledOrdering[];
}

export interface PeerInfo {
  peerStart: number;
  peerEnd: number;
  peerGroup: number;
}

export interface CompiledOrdering {
  readonly evaluate: Evaluate;
  readonly descending: boolean;
  readonly nullsFirst: boolean;
}

export class WindowCollector {
  readonly calls: WindowCall[] = [];

  constructor(readonly named: ReadonlyMap<string, WindowSpecification>) {}
}

type ExpressionOf<Kind extends Expression['kind']> = Extract<Expression, { kind: Kind }>;

const ROW_VALUE = '行の値（括弧で囲んだ値の組）';

// code-gauge-allow functionNcss -- The dispatch, one case per expression kind.
export function compileExpression(expression: Expression, context: ExpressionContext): Evaluate {
  if (
    context.grouping &&
    expression.kind !== 'literal' &&
    context.grouping.expressionKeys.has(expressionKey(expression, context))
  ) {
    // An expression that `GROUP BY` names has one value per group, which any row of the group gives.
    return compileExpression(expression, { ...context, grouping: undefined });
  }
  switch (expression.kind) {
    case 'literal': {
      const value = literalValue(expression, context);
      return () => value;
    }
    case 'column': {
      return columnExpression(expression, context);
    }
    case 'unary': {
      return unaryExpression(expression, context);
    }
    case 'binary': {
      return binary(expression, context);
    }
    case 'is': {
      return isExpression(expression, context);
    }
    case 'between': {
      return betweenExpression(expression, context);
    }
    case 'inList':
    case 'inQuery': {
      return inExpression(expression, context);
    }
    case 'like': {
      return like(expression, context);
    }
    case 'exists': {
      const query = subquery(expression.query, context).evaluate;
      return (frame) => query(frame).rows.length > 0;
    }
    case 'subquery': {
      return scalarSubquery(expression, context);
    }
    case 'quantified': {
      return quantified(expression, context);
    }
    case 'case': {
      return caseExpression(expression, context);
    }
    case 'cast': {
      return castExpression(expression, context);
    }
    case 'function': {
      return functionCall(expression, context);
    }
    case 'row': {
      throw unsupported(ROW_VALUE, expression);
    }
  }
}

function columnExpression(expression: ExpressionOf<'column'>, context: ExpressionContext): Evaluate {
  const reference = columnReference(expression, context);
  switch (reference.kind) {
    case 'alias': {
      return compileExpression(reference.expression, { ...context, aliases: undefined });
    }
    case 'text': {
      const { text } = expression.name;
      return () => text;
    }
    case 'column': {
      const { resolved } = reference;
      if (context.grouping && resolved.depth === 0 && !context.grouping.columns.has(resolved.index)) {
        throw ungroupedColumnError(expression.name.text, expression, context.run);
      }
      return columnReader(resolved);
    }
  }
}

/**
 * The error for a column outside `GROUP BY` and aggregates in a grouped query. With `ungroupedColumns: 'any'`, such a
 * column is one beside two or more `MIN` or `MAX`, whose row SQLite leaves unspecified.
 */
export function ungroupedColumnError(name: string, span: Span, run: RunContext): SqlRuntimeError {
  if (run.semantics.ungroupedColumns === 'any') {
    return unsupported(`MIN や MAX を 2 つ以上使う集約で、GROUP BY にない列「${name}」を読むこと`, span);
  }
  return new SqlRuntimeError(
    `列「${name}」は、GROUP BY に書くか、集約関数（COUNT や SUM など）の中で使ってください。`,
    span
  );
}

type ColumnReference =
  | { kind: 'column'; resolved: ResolvedColumn }
  | { kind: 'alias'; expression: Expression }
  | { kind: 'text' };

/** What a name refers to: a column, or where the dialect allows and no column has the name, an alias or text. */
function columnReference(expression: ExpressionOf<'column'>, context: ExpressionContext): ColumnReference {
  const { semantics } = context.run;
  const resolved = context.scope.find(semantics, expression.table, expression.name);
  if (resolved) return { kind: 'column', resolved };
  const aliased = expression.table ? undefined : context.aliases?.get(keyOf(semantics, expression.name));
  if (aliased) return { kind: 'alias', expression: aliased };
  rejectUnsupportedColumn(expression.name, semantics);
  if (!expression.table && expression.name.quoted && semantics.quotedUnknownNameIsText) return { kind: 'text' };
  return { kind: 'column', resolved: context.scope.resolve(semantics, expression.table, expression.name) };
}

/** Rejects a name that names no column when the dialect does not support what the name means. */
export function rejectUnsupportedColumn(name: Identifier, semantics: SqlSemantics): void {
  if (semantics.unsupportedColumnName?.(name)) throw unsupported(`「${name.text}」`, name);
}

function unaryExpression(expression: ExpressionOf<'unary'>, context: ExpressionContext): Evaluate {
  const operand = compileExpression(expression.operand, context);
  if (expression.operator === 'not') {
    return (frame) => {
      const truth = truthOf(operand(frame), context.run.semantics);
      return truth === null ? null : !truth;
    };
  }
  const sign = expression.operator;
  return located(expression, (frame) => {
    const value = operand(frame);
    if (value === null) return null;
    const { semantics } = context.run;
    const number = numberOperand(value, semantics);
    if (sign === '+') return number;
    return semantics.arithmeticResult ? semantics.arithmeticResult('-', 0n, number, negate(number)) : negate(number);
  });
}

function isExpression(expression: ExpressionOf<'is'>, context: ExpressionContext): Evaluate {
  const operand = compileExpression(expression.operand, context);
  const { not, test } = expression;
  switch (test.kind) {
    case 'null': {
      return (frame) => (operand(frame) === null) !== not;
    }
    case 'boolean': {
      return (frame) => (truthOf(operand(frame), context.run.semantics) === test.value) !== not;
    }
    case 'distinctFrom': {
      const other = compileExpression(test.other, context);
      const { semantics } = context.run;
      return (frame) => sameValue(operand(frame), other(frame), semantics) === not;
    }
  }
}

function betweenExpression(expression: ExpressionOf<'between'>, context: ExpressionContext): Evaluate {
  const operand = compileExpression(expression.operand, context);
  const low = compileExpression(expression.low, context);
  const high = compileExpression(expression.high, context);
  const compareLow = expressionComparison(expression.low, expression.operand, context);
  const compareHigh = expressionComparison(expression.operand, expression.high, context);
  return located(expression, (frame) => {
    const value = operand(frame);
    const result = and(compareLow(low(frame), value, '<='), () => compareHigh(value, high(frame), '<='));
    return negatedUnless(result, expression.not);
  });
}

function inExpression(expression: ExpressionOf<'inList' | 'inQuery'>, context: ExpressionContext): Evaluate {
  const operandItems = expression.operand.kind === 'row' ? expression.operand.items : [expression.operand];
  const operand = operandItems.map((item) => compileExpression(item, context));
  const candidates = inCandidates(expression, operandItems, context);
  return located(expression, (frame) => {
    const values = operand.map((item) => item(frame));
    const compared = candidates(frame);
    context.run.budget.spend(compared.length);
    return negatedUnless(membership(values, compared), expression.not);
  });
}

/** A candidate of an `IN`: values that compute only when compared, and how each compares with the operand's. */
interface Candidate {
  values: () => readonly SqlValue[];
  compare: readonly Compare[];
}

/** The candidates of an `IN`, each as many values as the operand has. */
function inCandidates(
  expression: ExpressionOf<'inList' | 'inQuery'>,
  operandItems: readonly Expression[],
  context: ExpressionContext
): (frame: Frame) => Candidate[] {
  const width = operandItems.length;
  if (expression.kind === 'inQuery') {
    const { columns, evaluate } = subquery(expression.query, context);
    if (columns !== width) {
      throw new SqlRuntimeError(`副問い合わせは列を${width}つ返すようにしてください。`, expression.query);
    }
    const converts = context.run.semantics.comparisonOperands !== undefined;
    const compare = operandItems.map((item) =>
      typedComparison(converts ? staticKind(item, context) : undefined, undefined, context)
    );
    return (frame) => evaluate(frame).rows.map((row) => ({ values: () => row, compare }));
  }
  const list = expression.list.map((item) => {
    const items = item.kind === 'row' ? item.items : [item];
    if (items.length !== width) throw new SqlRuntimeError('IN の左右で値の数が違います。', item);
    return {
      evaluate: items.map((part) => compileExpression(part, context)),
      compare: items.map((part, index) => expressionComparison(operandItems[index], part, context)),
    };
  });
  return (frame) =>
    list.map(({ evaluate, compare }) => ({ values: () => evaluate.map((item) => item(frame)), compare }));
}

function negatedUnless(result: boolean | null, not: boolean): boolean | null {
  return result === null ? null : result !== not;
}

function scalarSubquery(expression: ExpressionOf<'subquery'>, context: ExpressionContext): Evaluate {
  const query = singleColumnSubquery(expression.query, context);
  const firstRow = context.run.semantics.scalarSubqueryRows === 'first';
  return located(expression, (frame) => {
    const { rows } = query(frame);
    if (rows.length > 1 && !firstRow)
      throw new SqlRuntimeError('副問い合わせが2行以上を返しました。1行だけ返すようにしてください。');
    return rows[0]?.[0] ?? null;
  });
}

function caseExpression(expression: ExpressionOf<'case'>, context: ExpressionContext): Evaluate {
  const operand = expression.operand && compileExpression(expression.operand, context);
  const branches = expression.branches.map(({ when, result }) => ({
    when: compileExpression(when, context),
    result: compileExpression(result, context),
  }));
  const otherwise = expression.else ? compileExpression(expression.else, context) : () => null;
  const comparisons = expression.branches.map(({ when }) =>
    expression.operand ? expressionComparison(expression.operand, when, context) : undefined
  );
  return located(expression, (frame) => {
    const subject = operand?.(frame) ?? null;
    const branch = branches.find(({ when }, index) => {
      const compare = comparisons[index];
      return (compare ? compare(subject, when(frame), '=') : truthOf(when(frame), context.run.semantics)) === true;
    });
    return branch ? branch.result(frame) : otherwise(frame);
  });
}

function castExpression(expression: ExpressionOf<'cast'>, context: ExpressionContext): Evaluate {
  const type = castType(expression, context.run.semantics);
  if (!type) throw unsupported(`型「${expression.type.name}」`, expression.type);
  const operand = compileExpression(expression.operand, context);
  return located(expression, (frame) => {
    const value = operand(frame);
    return value === null ? null : type.coerce(value);
  });
}

function castType(expression: ExpressionOf<'cast'>, semantics: SqlSemantics): SqlType | undefined {
  return (semantics.castType ?? semantics.columnType)(expression.type);
}

function literalValue(expression: ExpressionOf<'literal'>, context: ExpressionContext): SqlValue {
  const { semantics } = context.run;
  const { value } = expression;
  if (value === '' && semantics.emptyStringIsNull) return null;
  if (!expression.type || value === null) return value;
  const type = semantics.columnType(expression.type);
  if (!type) throw unsupported(`型「${expression.type.name}」`, expression.type);
  try {
    return type.coerce(value);
  } catch (error) {
    throw withSpan(error, expression);
  }
}

/** Gives an error that an evaluation raises the span of the expression, unless an inner expression gave one. */
function located(span: Span, evaluate: Evaluate): Evaluate {
  return (frame) => {
    try {
      return evaluate(frame);
    } catch (error) {
      throw withSpan(error, span);
    }
  };
}

function withSpan(error: unknown, span: Span): unknown {
  return error instanceof SqlRuntimeError && !error.span ? new SqlRuntimeError(error.message, span) : error;
}

type Comparison = '=' | '<>' | '<' | '<=' | '>' | '>=';

export function compareValues(
  left: SqlValue,
  right: SqlValue,
  context: ExpressionContext,
  operator: Comparison
): boolean | null {
  if (left === null || right === null) return null;
  const order = compareNonNull(left, right, context.run.semantics);
  return holdsForOrder(operator === '=' ? '==' : operator === '<>' ? '!=' : operator, order);
}

type Compare = (left: SqlValue, right: SqlValue, operator: Comparison) => boolean | null;

/** Compares two expressions' values, which the dialect's `comparisonOperands` may convert first. */
function expressionComparison(left: Expression, right: Expression, context: ExpressionContext): Compare {
  if (!context.run.semantics.comparisonOperands) return typedComparison(undefined, undefined, context);
  return typedComparison(staticKind(left, context), staticKind(right, context), context);
}

/** Compares two values after the dialect's `comparisonOperands` converts them by the kinds of their types. */
function typedComparison(
  leftKind: SqlType['kind'] | undefined,
  rightKind: SqlType['kind'] | undefined,
  context: ExpressionContext
): Compare {
  const convert = context.run.semantics.comparisonOperands;
  if (!convert) return (left, right, operator) => compareValues(left, right, context, operator);
  return (left, right, operator) => {
    if (left === null || right === null) return null;
    const [a, b] = convert({ value: left, kind: leftKind }, { value: right, kind: rightKind });
    return compareValues(a, b, context, operator);
  };
}

function binary(expression: BinaryExpression, context: ExpressionContext): Evaluate {
  const left = compileExpression(expression.left, context);
  const right = compileExpression(expression.right, context);
  const { semantics } = context.run;
  const { operator } = expression;
  switch (operator) {
    case 'and': {
      return (frame) => and(truthOf(left(frame), semantics), () => truthOf(right(frame), semantics));
    }
    case 'or': {
      return (frame) => or(truthOf(left(frame), semantics), () => truthOf(right(frame), semantics));
    }
    case '||': {
      return located(expression, (frame) => boundedText(semantics.concatenate(left(frame), right(frame))));
    }
    case '=':
    case '<>':
    case '<':
    case '<=':
    case '>':
    case '>=': {
      if (expression.left.kind === 'row' || expression.right.kind === 'row') {
        throw unsupported('行の値（括弧で囲んだ値の組）', expression);
      }
      const compare = expressionComparison(expression.left, expression.right, context);
      return located(expression, (frame) => compare(left(frame), right(frame), operator));
    }
    default: {
      return (
        dateArithmeticOf(expression, left, right, context) ??
        located(expression, (frame) => arithmeticOf(operator, left(frame), right(frame), context))
      );
    }
  }
}

/** `+` or `-` with an operand that the query types as a date or a timestamp, or `undefined` for other arithmetic. */
function dateArithmeticOf(
  expression: BinaryExpression,
  left: Evaluate,
  right: Evaluate,
  context: ExpressionContext
): Evaluate | undefined {
  const { operator } = expression;
  if (operator !== '+' && operator !== '-') return undefined;
  const leftKind = staticKind(expression.left, context);
  const rightKind = staticKind(expression.right, context);
  if (!isDateKind(leftKind) && !isDateKind(rightKind)) return undefined;
  const { semantics } = context.run;
  return located(expression, (frame) => {
    const leftValue = left(frame);
    const rightValue = right(frame);
    if (leftValue === null || rightValue === null) return null;
    return semantics.dateArithmetic(
      operator,
      { value: leftValue, kind: leftKind },
      { value: rightValue, kind: rightKind }
    );
  });
}

/** The kind of type that an expression's values have when the query fixes it, which picks date arithmetic. */
export function staticKind(expression: Expression, context: ExpressionContext): SqlType['kind'] | undefined {
  const { semantics } = context.run;
  switch (expression.kind) {
    case 'column': {
      const reference = columnReference(expression, context);
      if (reference.kind === 'alias') return staticKind(reference.expression, { ...context, aliases: undefined });
      return reference.kind === 'text' ? 'text' : resolvedColumn(context.scope, reference.resolved)?.kind;
    }
    case 'literal': {
      return expression.type ? semantics.columnType(expression.type)?.kind : semantics.literalKind?.(expression.value);
    }
    case 'cast': {
      return castType(expression, semantics)?.kind;
    }
    case 'function': {
      return functionKind(expression, context);
    }
    case 'case': {
      const results = expression.branches.map((branch) => branch.result);
      return commonKind(expression.else ? [...results, expression.else] : results, context);
    }
    case 'subquery': {
      const { subqueryKinds } = context.run;
      if (subqueryKinds.has(expression.query)) return subqueryKinds.get(expression.query);
      const kind = compileQuery(expression.query, context.scope, context.run).columns[0]?.kind;
      subqueryKinds.set(expression.query, kind);
      return kind;
    }
    case 'binary': {
      return binaryKind(expression, context);
    }
    default: {
      return undefined;
    }
  }
}

function functionKind(call: FunctionCall, context: ExpressionContext): SqlType['kind'] | undefined {
  const definition = context.run.semantics.functions[call.name];
  const resultKind = definition?.resultKind;
  const [first] = call.arguments;
  if (resultKind === 'arguments') return commonKind(call.arguments, context);
  if (typeof resultKind === 'function') {
    return commonKind(
      resultKind(call.arguments.length).flatMap((index) => call.arguments[index] ?? []),
      context
    );
  }
  return resultKind === 'argument' ? first && staticKind(first, context) : resultKind;
}

/**
 * The kind of a result that may be any of `expressions`: the kind that all of them have, leaving out `NULL` and a
 * literal whose kind its context decides (PostgreSQL's `'2024-01-01'`), or none when they differ or one of them is of
 * an unknown kind, as databases convert a mix of kinds differently.
 */
function commonKind(expressions: readonly Expression[], context: ExpressionContext): SqlType['kind'] | undefined {
  const kinds = new Set<SqlType['kind'] | undefined>();
  for (const expression of expressions) {
    const kind = staticKind(expression, context);
    if (kind !== undefined || expression.kind !== 'literal') kinds.add(kind);
  }
  // A date mixed with a timestamp gives a timestamp, as every database here converts it.
  if (kinds.size === 2 && kinds.has('date') && kinds.has('timestamp')) return 'timestamp';
  return kinds.size === 1 ? [...kinds][0] : undefined;
}

/** A date or timestamp plus or minus a number keeps the date's kind. */
function binaryKind(expression: BinaryExpression, context: ExpressionContext): SqlType['kind'] | undefined {
  if (expression.operator !== '+' && expression.operator !== '-') return undefined;
  const leftKind = staticKind(expression.left, context);
  const rightKind = staticKind(expression.right, context);
  if (isDateKind(leftKind) && !isDateKind(rightKind)) return leftKind;
  return expression.operator === '+' && isDateKind(rightKind) && !isDateKind(leftKind) ? rightKind : undefined;
}

function arithmeticOf(
  operator: ArithmeticOperator,
  leftValue: SqlValue,
  rightValue: SqlValue,
  context: ExpressionContext
): SqlValue {
  if (leftValue === null || rightValue === null) return null;
  const { semantics } = context.run;
  const leftNumber = numberOperand(leftValue, semantics);
  const rightNumber = numberOperand(rightValue, semantics);
  if (
    (operator === '/' || operator === '%') &&
    semantics.divisionByZero === 'null' &&
    toDecimal(rightNumber).isZero()
  ) {
    return null;
  }
  const result = arithmetic(operator, leftNumber, rightNumber, semantics.integerDivision, semantics.exactQuotient);
  return semantics.arithmeticResult ? semantics.arithmeticResult(operator, leftNumber, rightNumber, result) : result;
}

/** `value IN (candidates)` in three-valued logic: unknown when no candidate matches but one is null. */
function membership(values: readonly SqlValue[], candidates: readonly Candidate[]): boolean | null {
  let unknown = false;
  for (const candidate of candidates) {
    const result = rowsEqual(values, candidate.values(), candidate.compare);
    if (result === true) return true;
    if (result === null) unknown = true;
  }
  return unknown ? null : false;
}

/** Whether two lists of values are equal, unknown when no pair differs but some pair involves NULL. */
function rowsEqual(left: readonly SqlValue[], right: readonly SqlValue[], compare: readonly Compare[]): boolean | null {
  let unknown = false;
  for (const [index, value] of left.entries()) {
    const result = compare[index](value, right[index] ?? null, '=');
    if (result === false) return false;
    if (result === null) unknown = true;
  }
  return unknown ? null : true;
}

function like(expression: LikeExpression, context: ExpressionContext): Evaluate {
  const operand = compileExpression(expression.operand, context);
  const pattern = compileExpression(expression.pattern, context);
  const escape = expression.escape && compileExpression(expression.escape, context);
  const { caseInsensitiveLike, likeCharacterKey, valueText = textOf } = context.run.semantics;
  const keyOf = likeCharacterKey ? (text: string) => [...text].map(likeCharacterKey).join('') : (text: string) => text;
  const matcherOf = likeMatcherCache(caseInsensitiveLike ? 'isu' : 'su', keyOf);
  const { not } = expression;
  return located(expression, (frame) => {
    const value = operand(frame);
    const patternValue = pattern(frame);
    const escapeValue = escape ? escape(frame) : undefined;
    if (value === null || patternValue === null || escapeValue === null) return null;
    const escapeText = escapeValue === undefined ? undefined : valueText(escapeValue);
    if (escapeText !== undefined && [...escapeText].length !== 1) {
      throw new SqlRuntimeError('ESCAPE には1文字を書いてください。');
    }
    return matcherOf(valueText(patternValue), escapeText)(keyOf(valueText(value))) !== not;
  });
}

/** Makes each pattern's matcher once per `LIKE`, as rows usually share the pattern. */
function likeMatcherCache(
  flags: string,
  keyOf: (text: string) => string
): (pattern: string, escape: string | undefined) => (text: string) => boolean {
  const cache = new Map<string, (text: string) => boolean>();
  return (pattern, escape) => {
    const cacheKey = `${escape ?? ''}\u0000${pattern}`;
    let matcher = cache.get(cacheKey);
    if (!matcher) {
      matcher = likeMatcher(likeSegments(pattern, escape, keyOf), flags);
      cache.set(cacheKey, matcher);
    }
    return matcher;
  };
}

/**
 * Matches the parts between the pattern's `%`s one after another, each at its leftmost place, which takes time linear
 * in the text for each part; one regular expression with `.*` for each `%` backtracks for a time that grows with the
 * text's length to the power of the number of `%`s.
 */
function likeMatcher(segments: readonly string[], flags: string): (text: string) => boolean {
  if (segments.length === 1) {
    const whole = new RegExp(`^${segments[0]}$`, flags);
    return (text) => whole.test(text);
  }
  const first = new RegExp(segments[0], `${flags}y`);
  const middles = segments.slice(1, -1).map((segment) => new RegExp(segment, `${flags}g`));
  const last = new RegExp(`${segments.at(-1)}$`, `${flags}g`);
  return (text) => {
    first.lastIndex = 0;
    if (!first.test(text)) return false;
    let position = first.lastIndex;
    for (const middle of middles) {
      middle.lastIndex = position;
      if (!middle.test(text)) return false;
      position = middle.lastIndex;
    }
    last.lastIndex = position;
    return last.test(text);
  };
}

/** The regular expressions of the parts of a `LIKE` pattern between its `%`s. */
function likeSegments(pattern: string, escape: string | undefined, keyOf: (text: string) => string): string[] {
  const segments = [''];
  const characters = [...pattern];
  for (let index = 0; index < characters.length; index++) {
    const character = characters[index];
    if (character === escape) {
      const next = characters[++index];
      if (next === undefined) throw new SqlRuntimeError('LIKE のパターンがエスケープ文字で終わっています。');
      segments[segments.length - 1] += escapeRegex(keyOf(next));
    } else if (character === '%') segments.push('');
    else if (character === '_') segments[segments.length - 1] += '.';
    else segments[segments.length - 1] += escapeRegex(keyOf(character));
  }
  return segments;
}

function escapeRegex(character: string): string {
  return character.replaceAll(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`);
}

/** A subquery, evaluated once when it refers to no outer column. */
function subquery(query: Query, context: ExpressionContext): { columns: number; evaluate: (frame: Frame) => Relation } {
  const compiled = compileQuery(query, context.scope, context.run);
  const columns = compiled.columns.length;
  if (compiled.correlated) return { columns, evaluate: (frame) => compiled.evaluate(frame) };
  let cached: Relation | undefined;
  return { columns, evaluate: (frame) => (cached ??= compiled.evaluate(frame)) };
}

function singleColumnSubquery(query: Query, context: ExpressionContext): (frame: Frame) => Relation {
  const { columns, evaluate } = subquery(query, context);
  if (columns !== 1) throw new SqlRuntimeError('副問い合わせは列を1つだけ返すようにしてください。', query);
  return evaluate;
}

function quantified(expression: QuantifiedExpression, context: ExpressionContext): Evaluate {
  const operand = compileExpression(expression.operand, context);
  const query = singleColumnSubquery(expression.query, context);
  const { operator, quantifier } = expression;
  return located(expression, (frame) => {
    const value = operand(frame);
    let unknown = false;
    const { rows } = query(frame);
    context.run.budget.spend(rows.length);
    for (const row of rows) {
      const result = compareValues(value, row[0], context, operator);
      if (result === null) unknown = true;
      else if (result === (quantifier === 'any')) return result;
    }
    return unknown ? null : quantifier === 'all';
  });
}

function functionCall(call: FunctionCall, context: ExpressionContext): Evaluate {
  const definition = context.run.semantics.functions[call.name];
  if (!definition) throw unsupported(`関数「${call.name}」`, call.nameSpan);
  const count = call.star ? 1 : call.arguments.length;
  if (count < definition.minArguments || count > definition.maxArguments) {
    throw new SqlRuntimeError(`関数「${call.name}」の引数の数が合いません。`, call);
  }
  if (definition.kind === 'aggregate') {
    if (call.star && !definition.acceptsStar)
      throw new SqlRuntimeError(`関数「${call.name}」に * は使えません。`, call);
  } else if (call.star || call.distinct || call.filter || call.orderBy) {
    throw new SqlRuntimeError(`関数「${call.name}」のこの書き方は使えません。`, call);
  }
  if (call.over) {
    if (definition.kind === 'scalar')
      throw new SqlRuntimeError(`関数「${call.name}」には OVER を付けられません。`, call);
    return windowCall(call, definition, call.over, context);
  }
  if (definition.kind === 'window') throw new SqlRuntimeError(`関数「${call.name}」には OVER (...) が必要です。`, call);
  if (definition.kind === 'aggregate') return aggregateCall(call, definition, context);
  return scalarCall(call, definition, context);
}

function scalarCall(call: FunctionCall, definition: ScalarFunction, context: ExpressionContext): Evaluate {
  const args = call.arguments.map((argument) => compileExpression(argument, context));
  const kinds = call.arguments.map((argument) => staticKind(argument, context));
  const functions = context.run.functions;
  if (definition.lazy) {
    return located(call, (frame) =>
      boundedText(
        definition.call(
          args.map((arg) => () => arg(frame)),
          functions,
          kinds
        )
      )
    );
  }
  return located(call, (frame) => {
    const values = args.map((arg) => arg(frame));
    return boundedText(
      definition.call(
        values.map((value) => () => value),
        functions,
        kinds
      )
    );
  });
}

function aggregateCall(call: FunctionCall, definition: AggregateFunction, context: ExpressionContext): Evaluate {
  if (context.aggregatesForbidden) {
    throw new SqlRuntimeError(`集約関数「${call.name}」は${context.aggregatesForbidden}では使えません。`, call);
  }
  const aggregate = compileAggregate(call, definition, {
    ...context,
    grouping: undefined,
    aggregatesForbidden: '集約関数の引数の中',
    windows: undefined,
  });
  return located(call, (frame) => aggregate((frame.group ?? [frame.row]).map((row) => ({ row, outer: frame.outer }))));
}

/**
 * Compiles an aggregate over the frames of its input rows, applying `FILTER`, the skipping of NULLs, the call's
 * `ORDER BY` and `DISTINCT`.
 */
// code-gauge-allow functionCognitiveComplexity -- FILTER, NULL skipping, ORDER BY and DISTINCT apply in this order to the input rows.
function compileAggregate(
  call: FunctionCall,
  definition: AggregateFunction,
  inner: ExpressionContext
): (frames: readonly Frame[]) => SqlValue {
  const args = call.arguments.map((argument) => compileExpression(argument, inner));
  const filter = call.filter && compileExpression(call.filter, inner);
  const orderBy = call.orderBy && compileOrdering(call.orderBy, inner);
  const { run } = inner;
  const { star } = call;
  const inputOf = (frame: Frame): { values: SqlValue[]; keys: SqlValue[] } | undefined => {
    run.budget.spend();
    if (filter && truthOf(filter(frame), run.semantics) !== true) return undefined;
    const values = star ? [] : args.map((arg) => arg(frame));
    if (!definition.keepsNulls && values.includes(null)) return undefined;
    return { values, keys: orderBy?.map(({ evaluate }) => evaluate(frame)) ?? [] };
  };
  return (frames) => {
    const inputs = frames.flatMap((frame) => inputOf(frame) ?? []);
    if (orderBy) inputs.sort((left, right) => compareKeys(left.keys, right.keys, orderBy, run));
    const accumulator = definition.start(run.functions);
    const taken = call.distinct ? distinctInputs(inputs, inner) : inputs;
    if (call.distinct && !orderBy && run.semantics.sortsDistinctAggregates) {
      const ascending = call.arguments.map(() => ({ descending: false, nullsFirst: false }));
      taken.sort((left, right) => compareKeys(left.values, right.values, ascending, run));
    }
    for (const { values } of taken) accumulator.add(values);
    return boundedText(accumulator.result());
  };
}

/** The inputs whose values no earlier input's values equal. */
function distinctInputs<T extends { values: readonly SqlValue[] }>(
  inputs: readonly T[],
  context: ExpressionContext
): T[] {
  const seen = new Set<string>();
  return inputs.filter(({ values }) => {
    const key = values.map((value) => keyOfValue(value, context)).join('\u0000');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** A key that is equal for values that compare equal, with text compared as the dialect compares it. */
export function keyOfValue(value: SqlValue, context: { run: RunContext }): string {
  return typeof value === 'string' ? `s${context.run.semantics.textKey(value)}` : valueKey(value);
}

function windowCall(
  call: FunctionCall,
  definition: AggregateFunction | WindowFunction,
  over: WindowSpecification,
  context: ExpressionContext
): Evaluate {
  const collector = context.windows;
  if (!collector) throw new SqlRuntimeError(`ウィンドウ関数「${call.name}」はここでは使えません。`, call);
  const specification = resolveWindow(over, collector);
  const inner: ExpressionContext = { ...context, windows: undefined };
  const partitionBy = specification.partitionBy.map((expression) => compileExpression(expression, inner));
  const orderBy = compileOrdering(specification.orderBy, inner);
  const { run } = context;
  let evaluate: WindowCall['evaluate'];
  if (definition.kind === 'window') {
    const args = call.arguments.map((argument) => compileExpression(argument, inner));
    evaluate = (rows, index, frameStart, frameEnd, peers) =>
      definition.evaluate(
        {
          index,
          size: rows.length,
          ...peers,
          frameStart,
          frameEnd,
          argument: (position, row) => args[position]?.(rows[row]) ?? null,
        },
        run.functions
      );
  } else {
    const aggregate = compileAggregate(call, definition, inner);
    evaluate = (rows, _index, frameStart, frameEnd) => aggregate(rows.slice(frameStart, frameEnd));
  }
  const index = collector.calls.length;
  collector.calls.push({ evaluate, specification, partitionBy, orderBy });
  return (frame) => {
    const value = frame.windows?.[index];
    if (value === undefined) throw new Error('A window function was read before it was computed');
    return value;
  };
}

/** Merges a window that refers to a named window of `WINDOW` with that window. */
function resolveWindow(
  window: WindowSpecification,
  collector: WindowCollector,
  resolving = new Set<WindowSpecification>([window])
): WindowSpecification {
  if (!window.base) return window;
  const base = collector.named.get(window.base.text.toUpperCase()) ?? collector.named.get(window.base.text);
  if (!base) throw new SqlRuntimeError(`ウィンドウ「${window.base.text}」がありません。`, window.base);
  if (resolving.has(base))
    throw new SqlRuntimeError(`ウィンドウ「${window.base.text}」が自分自身を参照しています。`, window.base);
  // The windows on the path from the call's own, which a chain of windows only extends.
  resolving.add(base);
  const resolved = resolveWindow(base, collector, resolving);
  return {
    ...window,
    base: undefined,
    partitionBy: resolved.partitionBy,
    orderBy: window.orderBy.length > 0 ? window.orderBy : resolved.orderBy,
    frame: window.frame ?? resolved.frame,
  };
}

export function compileOrdering(terms: readonly OrderingTerm[], context: ExpressionContext): CompiledOrdering[] {
  return terms.map((term) => ({
    evaluate: compileExpression(term.expression, context),
    descending: term.descending,
    nullsFirst: nullsFirst(term, context.run),
  }));
}

export function nullsFirst(term: OrderingTerm, run: RunContext): boolean {
  return term.nullsFirst ?? term.descending !== run.semantics.nullsFirstWhenAscending;
}

/**
 * Compares two rows' sort keys. Ties keep the order the rows had, which a stable sort preserves, although databases
 * leave the order of ties undefined.
 */
export function compareKeys(
  left: readonly SqlValue[],
  right: readonly SqlValue[],
  orderings: readonly { descending: boolean; nullsFirst: boolean }[],
  run: RunContext
): number {
  for (const [index, { descending, nullsFirst: first }] of orderings.entries()) {
    const a = left[index];
    const b = right[index];
    if (a === null || b === null) {
      if (a === b) continue;
      return (a === null) === first ? -1 : 1;
    }
    const order = compareNonNull(a, b, run.semantics);
    if (order !== 0) return descending ? -order : order;
  }
  return 0;
}

/** A key that is equal for expressions written alike, to match a `SELECT` expression with a `GROUP BY` expression. */
export function expressionKey(expression: Expression, context: { run: RunContext }): string {
  const { semantics } = context.run;
  return JSON.stringify(expression, (key, value: unknown) => {
    if (key === 'start' || key === 'end' || key === 'nameSpan') return;
    if (typeof value === 'bigint') return `${value}n`;
    if (value && typeof value === 'object' && 'quoted' in value && 'text' in value) {
      return semantics.identifierKey(semantics.identifierName(value as { text: string; quoted: boolean } & Span));
    }
    return value;
  });
}
