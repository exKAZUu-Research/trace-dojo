import { type ColumnId, columnIdsOf, columnSql, parseColumn, type SqlSource } from './columns';

export const AGGREGATES = {
  COUNT: '件数',
  SUM: '合計',
  AVG: '平均',
  MAX: '最大',
  MIN: '最小',
} as const;
export type Aggregate = keyof typeof AGGREGATES;

/** The functions that a window function can be: those that rank rows, and the aggregates. */
export const WINDOW_FUNCTIONS = {
  ROW_NUMBER: '行番号',
  RANK: '順位',
  DENSE_RANK: '飛ばさない順位',
  ...AGGREGATES,
} as const;
export type WindowFunction = keyof typeof WINDOW_FUNCTIONS;

/**
 * A column of a result that learners can assemble: a column of the tables, an aggregate of one, or a window function,
 * whose `OVER` comes from the parts that learners make in steps of their own.
 */
export type SelectItem =
  | { kind: 'column'; column: ColumnId }
  /** `column` is `undefined` for `COUNT(*)`. */
  | { kind: 'aggregate'; aggregate: Aggregate; column: ColumnId | undefined }
  /** `column` is `undefined` for a function that ranks rows and for `COUNT(*)`. */
  | { kind: 'window'; function: WindowFunction; column: ColumnId | undefined };

/** An item as SQL writes it, without the `OVER` of a window function. */
export function itemSql(item: SelectItem, sources: readonly SqlSource[]): string {
  if (item.kind === 'column') return columnSql(item.column, sources);
  const name = item.kind === 'aggregate' ? item.aggregate : item.function;
  const argument = item.column ? columnSql(item.column, sources) : name === 'COUNT' ? '*' : '';
  return `${name}(${argument})`;
}

export function itemLabel(item: SelectItem, sources: readonly SqlSource[]): string {
  if (item.kind === 'column') return columnSql(item.column, sources);
  if (item.kind === 'window') return `${itemSql(item, sources)} OVER`;
  const label = AGGREGATES[item.aggregate];
  return item.column ? `${columnSql(item.column, sources)} の${label}` : label;
}

export function itemsEqual(left: SelectItem, right: SelectItem): boolean {
  return left.column === right.column && functionOf(left) === functionOf(right);
}

function functionOf(item: SelectItem): string | undefined {
  if (item.kind === 'aggregate') return item.aggregate;
  return item.kind === 'window' ? `${item.function} OVER` : undefined;
}

const ITEM =
  /^(?:(?<aggregate>COUNT|SUM|AVG|MAX|MIN)\((?<argument>\*|[\w.]+)\)|(?<column>\*|[\w.]+))(?:\s+AS\s+\S+)?$/i;
const WINDOW_ITEM =
  /^(?<name>ROW_NUMBER|RANK|DENSE_RANK|COUNT|SUM|AVG|MAX|MIN)\(\s*(?<argument>\*|[\w.]+)?\s*\)\s+OVER\s*\([^()]*\)(?:\s+AS\s+\S+)?$/i;

/** Reads a `SELECT` clause, or returns `undefined` when it has an item that learners cannot assemble. */
export function parseSelectItems(clause: string, sources: readonly SqlSource[]): SelectItem[] | undefined {
  const items = topLevelItems(clause.replace(/^SELECT\s+(?:DISTINCT\s+)?/i, '')).map((item) =>
    parseItem(item.trim(), sources)
  );
  return items.every((item) => item !== undefined) ? items.flat() : undefined;
}

/** Reads an item of a `SELECT` clause, of which `*` stands for several. */
export function parseItem(sql: string, sources: readonly SqlSource[]): SelectItem[] | undefined {
  const window = WINDOW_ITEM.exec(sql)?.groups;
  if (window) return parseWindowItem(window.name, window.argument, sources);
  const { aggregate, argument, column } = ITEM.exec(sql)?.groups ?? {};
  if (column === '*') return columnIdsOf(sources).map((id) => ({ kind: 'column', column: id }));
  if (column) {
    const id = parseColumn(column, sources);
    return id && [{ kind: 'column', column: id }];
  }
  if (!aggregate) return undefined;
  const id = argument === '*' ? undefined : parseColumn(argument, sources);
  if (argument !== '*' && !id) return undefined;
  return [{ kind: 'aggregate', aggregate: aggregate.toUpperCase() as Aggregate, column: id }];
}

function parseWindowItem(
  name: string,
  argument: string | undefined,
  sources: readonly SqlSource[]
): SelectItem[] | undefined {
  const windowFunction = name.toUpperCase() as WindowFunction;
  const ranks = !Object.hasOwn(AGGREGATES, windowFunction);
  // A function that ranks rows takes no argument, and an aggregate takes one, which only `COUNT` may make `*`.
  if (ranks !== (argument === undefined) || (argument === '*' && windowFunction !== 'COUNT')) return undefined;
  const column = argument === undefined || argument === '*' ? undefined : parseColumn(argument, sources);
  if (argument !== undefined && argument !== '*' && !column) return undefined;
  return [{ kind: 'window', function: windowFunction, column }];
}

/** The items of a list that commas split, except the commas in parentheses, as in `OVER (PARTITION BY a, b)`. */
function topLevelItems(list: string): string[] {
  const items = [''];
  let depth = 0;
  for (const character of list) {
    if (character === '(') depth++;
    if (character === ')') depth--;
    if (character === ',' && depth === 0) items.push('');
    else items[items.length - 1] += character;
  }
  return items;
}
