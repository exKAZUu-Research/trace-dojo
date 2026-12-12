import type { Expression, Query, SelectItem, TypeName } from '../ast';

/**
 * The name PostgreSQL gives a result column that has no alias and is not a plain column: a function's name, the name of
 * what a cast or `CASE` returns when that has one, or `?column?`.
 */
export function postgresqlColumnName(expression: Expression): string {
  return figureName(expression)?.name ?? '?column?';
}

/** A name with its strength: a weak name (a type's or `case`) gives way to a strong one found inside. */
interface FiguredName {
  name: string;
  strong: boolean;
}

function figureName(expression: Expression): FiguredName | undefined {
  switch (expression.kind) {
    case 'column': {
      return { name: identifierText(expression.name), strong: true };
    }
    case 'function': {
      // An operator that converts to a call, such as `~`, is not named by its function.
      if (expression.nameSpan.start !== expression.start) return undefined;
      return { name: expression.name.toLowerCase(), strong: true };
    }
    case 'cast': {
      const inner = figureName(expression.operand);
      return inner?.strong ? inner : { name: typeColumnName(expression.type), strong: false };
    }
    case 'literal': {
      return expression.type ? { name: typeColumnName(expression.type), strong: false } : undefined;
    }
    case 'case': {
      const inner = expression.else && figureName(expression.else);
      return inner?.strong ? inner : { name: 'case', strong: false };
    }
    case 'exists': {
      return { name: 'exists', strong: true };
    }
    case 'subquery': {
      const name = queryColumnName(expression.query);
      return name === undefined ? undefined : { name, strong: true };
    }
    case 'row': {
      return { name: 'row', strong: true };
    }
    default: {
      return undefined;
    }
  }
}

/** A name as PostgreSQL folds it in a UTF-8 database: unquoted ASCII letters to lower case, and nothing else. */
export function identifierText(identifier: { text: string; quoted: boolean }): string {
  return identifier.quoted
    ? identifier.text
    : identifier.text.replaceAll(/[A-Z]+/g, (letters) => letters.toLowerCase());
}

/** The name of a scalar subquery's only column. */
function queryColumnName(query: Query): string | undefined {
  const { body } = query;
  if (body.kind !== 'select' || body.items.length !== 1) return undefined;
  const [item] = body.items as [SelectItem];
  if (item.kind !== 'expression') return undefined;
  return item.alias ? identifierText(item.alias) : postgresqlColumnName(item.expression);
}

/** PostgreSQL's internal name of a type, which names a cast's column. */
const TYPE_COLUMN_NAMES: Readonly<Record<string, string>> = {
  INT: 'int4',
  INTEGER: 'int4',
  INT4: 'int4',
  SMALLINT: 'int2',
  INT2: 'int2',
  BIGINT: 'int8',
  INT8: 'int8',
  REAL: 'float4',
  FLOAT4: 'float4',
  FLOAT: 'float8',
  FLOAT8: 'float8',
  'DOUBLE PRECISION': 'float8',
  DECIMAL: 'numeric',
  DEC: 'numeric',
  NUMERIC: 'numeric',
  BOOLEAN: 'bool',
  BOOL: 'bool',
  CHAR: 'bpchar',
  CHARACTER: 'bpchar',
  VARCHAR: 'varchar',
  'CHARACTER VARYING': 'varchar',
  TEXT: 'text',
  DATE: 'date',
  TIMESTAMP: 'timestamp',
  TIME: 'time',
  INTERVAL: 'interval',
};

function typeColumnName(type: TypeName): string {
  return TYPE_COLUMN_NAMES[type.name] ?? type.name.toLowerCase();
}
