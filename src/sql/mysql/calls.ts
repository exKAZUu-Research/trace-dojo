import type { Expression, FunctionCall, Span, TypeName } from '../ast';
import type { SyntaxConverter, SyntaxNode } from '../convert/converter';
import { SqlSyntaxError } from '../convert/syntaxError';
import { spanOf, TokenCursor, unexpected } from '../convert/tokens';
import { GROUP_CONCAT_WITH_SEPARATOR, TRIM_OPERATORS } from './functions';

/** The parts of a call that a converter of a call written with keywords reads. */
interface CallReader {
  name: string;
  /** The tokens after the opening parenthesis. */
  cursor: TokenCursor;
  c: SyntaxConverter;
  node: SyntaxNode;
  /** Reads the closing parenthesis and makes the call of `name` with `args`. */
  finish: (name: string, args: Expression[]) => FunctionCall;
}

/** Converters of the calls that MySQL writes with keywords among the arguments, by name. */
const KEYWORD_CALLS: Readonly<Record<string, (call: CallReader) => Expression | undefined>> = {
  CAST: cast,
  CONVERT: cast,
  EXTRACT: extract,
  POSITION: position,
  TRIM: trim,
  SUBSTRING: substringFrom,
  SUBSTR: substringFrom,
  DATE_ADD: dateInterval,
  DATE_SUB: dateInterval,
  ADDDATE: dateInterval,
  SUBDATE: dateInterval,
  GROUP_CONCAT: groupConcat,
  TIMESTAMPDIFF: timestampDiff,
  IF: ifCall,
};

/** The types that `CAST` and `CONVERT` convert to in MySQL, which differ from the types of columns. */
const CAST_TYPES = new Set([
  'SIGNED',
  'SIGNED INTEGER',
  'SIGNED INT',
  'UNSIGNED',
  'UNSIGNED INTEGER',
  'UNSIGNED INT',
  'CHAR',
  'NCHAR',
  'DATE',
  'DATETIME',
  'DECIMAL',
  'DOUBLE',
  'DOUBLE PRECISION',
  'FLOAT',
  'REAL',
]);

/** A call written with keywords among its arguments, or `undefined` to leave the call to the common converter. */
export function keywordCall(node: SyntaxNode, c: SyntaxConverter): Expression | undefined {
  const nameNode = node.childForFieldName('name');
  if (nameNode?.type !== 'identifier') return undefined;
  const name = nameNode.text.toUpperCase();
  const convert = KEYWORD_CALLS[name];
  if (!convert) return undefined;
  const cursor = TokenCursor.of(node, new Set(['argument_list']));
  cursor.expectType('identifier');
  cursor.expectKeyword('(');
  const finish = (callName: string, args: Expression[]): FunctionCall => {
    cursor.expectKeyword(')');
    cursor.expectEnd();
    return callOf(callName, args, spanOf(nameNode), spanOf(node));
  };
  return convert({ name, cursor, c, node, finish });
}

export function callOf(name: string, args: Expression[], nameSpan: Span, span: Span): FunctionCall {
  return {
    kind: 'function',
    name,
    nameSpan,
    arguments: args,
    star: false,
    distinct: false,
    filter: undefined,
    over: undefined,
    ...span,
  };
}

/** `CAST(x AS type)` and `CONVERT(x, type)`. */
function cast({ name, cursor, c, node }: CallReader): Expression {
  const operand = c.expression(cursor.expectNamed());
  cursor.expectKeyword(name === 'CAST' ? 'AS' : ',');
  const typeNode = cursor.expectNamed();
  // MySQL's grammar reads a one-word type such as `SIGNED` as a column name.
  const type: TypeName =
    typeNode.type === 'column_reference'
      ? { name: typeNode.text.toUpperCase(), arguments: [], ...spanOf(typeNode) }
      : c.typeName(typeNode);
  if (!CAST_TYPES.has(type.name)) throw unexpected(typeNode);
  cursor.expectKeyword(')');
  cursor.expectEnd();
  return { kind: 'cast', operand, type, ...spanOf(node) };
}

/** `EXTRACT(unit FROM date)`, which becomes `EXTRACT('UNIT', date)`. */
function extract({ cursor, c, finish }: CallReader): Expression {
  const unit = cursor.expectNamed();
  cursor.expectKeyword('FROM');
  const unitText: Expression = { kind: 'literal', value: unit.text.toUpperCase(), ...spanOf(unit) };
  return finish('EXTRACT', [unitText, c.expression(cursor.expectNamed())]);
}

/** `POSITION(needle IN haystack)`, which the grammar reads as a call of an `IN` expression. */
function position({ cursor, c, finish }: CallReader): Expression {
  const inner = TokenCursor.of(cursor.expectType('in_expression'));
  const needle = c.expression(inner.expectNamed());
  inner.expectKeyword('IN');
  const haystack = c.expression(inner.expectNamed());
  inner.expectEnd();
  return finish('POSITION', [needle, haystack]);
}

/** `TRIM(s)`, `TRIM([BOTH | LEADING | TRAILING] [remove] FROM s)` and `TRIM(remove FROM s)`. */
function trim({ cursor, c, node, finish }: CallReader): Expression {
  const side = cursor.acceptOneOf('BOTH', 'LEADING', 'TRAILING') as keyof typeof TRIM_OPERATORS | undefined;
  const first = cursor.isKeyword('FROM') ? undefined : c.expression(cursor.expectNamed());
  if (!cursor.acceptKeyword('FROM')) {
    if (!first || side) throw unexpected(node);
    return finish('TRIM', [first]);
  }
  const value = c.expression(cursor.expectNamed());
  if (first) return finish(TRIM_OPERATORS[side ?? 'BOTH'], [value, first]);
  return finish(side === 'LEADING' ? 'LTRIM' : side === 'TRAILING' ? 'RTRIM' : 'TRIM', [value]);
}

/** `SUBSTRING(s FROM start [FOR length])`; the form with commas is the common one. */
function substringFrom({ name, cursor, c, finish }: CallReader): Expression | undefined {
  const value = cursor.expectNamed();
  if (!cursor.acceptKeyword('FROM')) return undefined;
  const args = [c.expression(value), c.expression(cursor.expectNamed())];
  if (cursor.acceptKeyword('FOR')) args.push(c.expression(cursor.expectNamed()));
  return finish(name, args);
}

/**
 * `DATE_ADD(date, INTERVAL n unit)` and its kin, which take the amount and the unit as arguments, and
 * `ADDDATE(date, days)`.
 */
function dateInterval({ name, cursor, c, finish }: CallReader): Expression {
  const date = c.expression(cursor.expectNamed());
  cursor.expectKeyword(',');
  const interval = cursor.acceptType('interval_expression');
  if (interval) return finish(name, [date, ...intervalArguments(interval, c)]);
  if (name !== 'ADDDATE' && name !== 'SUBDATE') throw unexpected(cursor.peek() ?? cursor.parent);
  const days = c.expression(cursor.expectNamed());
  return finish(name, [date, days, { kind: 'literal', value: 'DAY', start: days.end, end: days.end }]);
}

/** `GROUP_CONCAT([DISTINCT] x, ... [ORDER BY ...] [SEPARATOR s])`, which takes the separator as its last argument. */
function groupConcat({ cursor, c, finish }: CallReader): Expression {
  const distinct = cursor.acceptKeyword('DISTINCT');
  const args: Expression[] = [];
  do args.push(c.expression(cursor.expectNamed()));
  while (cursor.acceptKeyword(','));
  const order = cursor.acceptType('order_by_clause');
  const orderBy = order ? c.orderBy(order) : undefined;
  if (!cursor.acceptKeyword('SEPARATOR')) return { ...finish('GROUP_CONCAT', args), distinct, orderBy };
  const separator = c.expression(cursor.expectType('string_literal'));
  return { ...finish(GROUP_CONCAT_WITH_SEPARATOR, [...args, separator]), distinct, orderBy };
}

/** `IF(condition, then, otherwise)`, which is `CASE WHEN condition THEN then ELSE otherwise END`, and has its kind. */
function ifCall({ cursor, c, node }: CallReader): Expression {
  const args: Expression[] = [];
  do args.push(c.expression(cursor.expectNamed()));
  while (cursor.acceptKeyword(','));
  cursor.expectKeyword(')');
  cursor.expectEnd();
  const [when, result, otherwise] = args;
  if (args.length !== 3) throw new SqlSyntaxError('関数「IF」の引数の数が合いません。', spanOf(node));
  return { kind: 'case', operand: undefined, branches: [{ when, result }], else: otherwise, ...spanOf(node) };
}

/** `TIMESTAMPDIFF(unit, from, to)`, which takes the unit as text. */
function timestampDiff({ cursor, c, finish }: CallReader): Expression {
  const unit = cursor.expectType('column_reference');
  const args: Expression[] = [{ kind: 'literal', value: unit.text.toUpperCase(), ...spanOf(unit) }];
  cursor.expectKeyword(',');
  args.push(c.expression(cursor.expectNamed()));
  cursor.expectKeyword(',');
  args.push(c.expression(cursor.expectNamed()));
  return finish('TIMESTAMPDIFF', args);
}

/** The amount and the unit (as text) of `INTERVAL amount unit`. */
export function intervalArguments(node: SyntaxNode, c: SyntaxConverter): [Expression, Expression] {
  const cursor = TokenCursor.of(node);
  cursor.expectKeyword('INTERVAL');
  const amount = c.expression(cursor.expectNamed());
  const unit = cursor.expectType('identifier');
  cursor.expectEnd();
  return [amount, { kind: 'literal', value: unit.text.toUpperCase(), ...spanOf(unit) }];
}
